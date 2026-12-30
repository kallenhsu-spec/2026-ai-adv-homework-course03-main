# FEATURES.md — 功能清單與行為描述

狀態圖例：✅ 已完成　🟡 部分完成 / Demo 行為　⛔ 未實作（僅預留）

所有 API 回應格式見 [ARCHITECTURE.md §4](./ARCHITECTURE.md)：`{ data, error, message }`。
以下「驗證順序」代表程式實際檢查順序，第一個失敗的條件決定回應。

---

## 功能總表

| 區塊 | 功能 | 狀態 |
|------|------|------|
| 認證 | 註冊 / 登入 / 取得個人資料 | ✅ |
| 認證 | 登出、改密碼、忘記密碼、Refresh token、Email 驗證 | ⛔（登出僅前端清 localStorage） |
| 商品 | 公開列表（分頁）/ 詳情 | ✅ |
| 商品 | 搜尋、分類、排序、多圖 | ⛔ |
| 購物車 | 訪客（Session）+ 登入雙模式 CRUD | ✅ |
| 購物車 | 訪客購物車登入 / 註冊後併入會員（同商品相加，上限為庫存） | ✅ |
| 訂單 | 逾時未付款自動取消並回補庫存 | ✅ |
| 訂單 | 由購物車建立訂單（transaction 扣庫存） | ✅ |
| 訂單 | 使用者訂單列表 / 詳情 | ✅ |
| 付款 | ECPay 綠界 AIO（信用卡、網路 ATM 等；主動查詢驗證） | 🟡（本地端；無 Server Notify；金額含運費） |
| 運費 | 宅配 / 超商取貨 / 偏遠 / 急件，計入訂單總額 | ✅ |
| 後台 | 商品列表 / 新增 / 編輯 / 刪除 | ✅ |
| 後台 | 訂單列表（狀態篩選）/ 詳情 | ✅ |
| 後台 | 訂單狀態手動修改、出貨、退款 | ⛔ |
| 前端頁面 | 首頁、商品詳情、購物車、結帳、登入/註冊、我的訂單、訂單詳情、404 | ✅ |
| 前端頁面 | 後台商品管理、後台訂單管理 | ✅ |
| 工具 | OpenAPI spec 產生（`npm run openapi`） | ✅ |
| 測試 | Vitest + Supertest 共 85 案例 | 🟡（見 TESTING.md 覆蓋缺口） |

---

## 1. 認證 `/api/auth`

### 1.1 `POST /api/auth/register` — 註冊 ✅

| 欄位 | 必填 | 規則 |
|------|------|------|
| `email` | ✅ | 符合 `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` |
| `password` | ✅ | 長度 ≥ 6 |
| `name` | ✅ | 非空 |

**驗證順序**：三欄位任一缺 → 400「email、password、name 為必填欄位」→ Email 格式 → 400「Email 格式不正確」→ 密碼長度 → 400「密碼至少需要 6 個字元」→ Email 已存在 → **409 `CONFLICT`「Email 已被註冊」**。

**行為**：
- `role` 一律為 `'user'`，**不能由請求指定**（沒有建立 admin 的 API，admin 只來自種子資料）。
- 密碼以 `bcrypt.hashSync(password, 10)` 儲存。
- 註冊成功即簽發 JWT（7 天），**註冊後不需再登入**。
- Email 區分大小寫，不 trim；`"A@x.com"` 與 `"a@x.com"` 視為不同帳號。
- 成功回 **201**：`data: { user: { id, email, name, role }, token }`，`message: '註冊成功'`。

### 1.2 `POST /api/auth/login` — 登入 ✅

- 必填：`email`、`password`（缺一 → 400「email 和 password 為必填欄位」）。
- 帳號不存在與密碼錯誤**回傳相同訊息**「Email 或密碼錯誤」（401 `UNAUTHORIZED`），避免帳號枚舉。
- 成功回 200，結構同註冊，`message: '登入成功'`。
- 沒有登入失敗次數限制 / rate limit。

> 前端注意：`apiFetch` 遇任何 401 都會清除登入資料並導向 `/login`。登入頁密碼錯誤時，頁面會重新載入，使用者可能只看到 toast 閃現或看不到錯誤訊息。這是現況行為。

### 1.3 `GET /api/auth/profile` — 個人資料 ✅（需 JWT）

回傳 `{ id, email, name, role, created_at }`（不含 `password_hash`）。token 有效但使用者已被刪除 → `authMiddleware` 先擋下為 401；程式中的 404「使用者不存在」實際上幾乎不會觸發。

---

## 2. 商品（公開）`/api/products`

### 2.1 `GET /api/products` — 列表 ✅

| 查詢參數 | 預設 | 規則 |
|----------|------|------|
| `page` | 1 | `parseInt`，< 1 或無法解析 → 1 |
| `limit` | 10 | `parseInt` 後夾在 1~100；無法解析（含 `0`）→ 10 |

- 排序：`created_at DESC`。
- 回傳 `data: { products: [...全部欄位], pagination: { total, page, limit, totalPages } }`。
- **不會**因 `page` 超過總頁數而報錯，回空陣列。
- 前台首頁使用 `limit=9`。

### 2.2 `GET /api/products/:id` — 詳情 ✅

回傳單筆商品全欄位；不存在 → 404 `NOT_FOUND`「商品不存在」。公開端點會回傳 `stock` 的實際數字。

---

## 3. 購物車 `/api/cart`（雙模式認證）

身分判定見 [ARCHITECTURE.md §5.4](./ARCHITECTURE.md)。簡述：

| 請求 header | 結果 |
|-------------|------|
| `Authorization: Bearer <有效 JWT>` | 以 `user_id` 操作（即使同時帶 `X-Session-Id`） |
| `Authorization: Bearer <無效/過期 JWT>` | **直接 401**，不會退回 session |
| 僅 `X-Session-Id: <任意字串>` | 以 `session_id` 操作（訪客） |
| 都沒有 | 401「請提供有效的登入 Token 或 X-Session-Id」 |

所有操作都限定在目前擁有者範圍內：存取別人的項目一律回 **404「購物車項目不存在」**（不洩漏是否存在）。

### 3.1 `GET /api/cart` ✅

回傳 `data: { items, total }`：

```json
{
  "items": [
    { "id": "...", "product_id": "...", "quantity": 2,
      "product": { "name": "...", "price": 1680, "stock": 30, "image_url": "..." } }
  ],
  "total": 3360
}
```

`total` = Σ `product.price × quantity`（以**當前**商品價格計，**不含運費**）。不會因庫存低於購物車數量而調整或警告。

### 3.2 `POST /api/cart` — 加入購物車 ✅

| 欄位 | 必填 | 預設 | 規則 |
|------|------|------|------|
| `productId` | ✅ | — | 必須存在 |
| `quantity` | ❌ | 1 | `parseInt(quantity)` 後須為 ≥ 1 的整數 |

**驗證順序**：缺 `productId` → 400「productId 為必填欄位」→ `quantity` 非正整數 → 400「quantity 必須為正整數」→ 商品不存在 → **404**「商品不存在」→ 庫存檢查。

**累加邏輯（業務規則）**：
- 同一擁有者已有同 `product_id` 的項目 → `newQty = 既有 quantity + qty`；`newQty > stock` → 400 `STOCK_INSUFFICIENT`「庫存不足」；否則 `UPDATE` 該列（**不會新增第二列**）。
- 沒有 → 檢查 `qty > stock` → 否則 `INSERT`。
- 兩種情況成功都回 **HTTP 200**（不是 201），`data: { id, product_id, quantity }`（`quantity` 為**累加後**的數量），`message: '已加入購物車'`。
- `parseInt` 會截斷：`"2.9"` → 2、`"3abc"` → 3；傳 `0`、負數、`"abc"` → 400。
- 庫存**不預留**：加入購物車不扣庫存，只有建立訂單才扣。

### 3.3 `PATCH /api/cart/:itemId` — 修改數量 ✅

- Body：`{ quantity }`（必填，`parseInt` 後 ≥ 1，否則 400「quantity 必須為正整數」）。
- **設定絕對數量**（不是增減）。
- 項目不屬於目前擁有者或不存在 → 404；`quantity > 該商品庫存` → 400 `STOCK_INSUFFICIENT`。
- 回傳 `data: { id, product_id, quantity }`，`message: '數量已更新'`。
- 想把數量降到 0 必須改用 DELETE（`quantity < 1` 會被拒絕）。

### 3.4 `DELETE /api/cart/:itemId` ✅

成功回 `data: null`、`message: '已從購物車移除'`；不存在 / 非自己的 → 404。

### 3.5 已知限制

- 登入 / 註冊請求帶 `X-Session-Id` 時，訪客購物車併入會員（`src/services/cartMerge.js`）。
- 沒有「清空購物車」端點（只有下單時伺服器自動清空該使用者購物車）。
- 訪客購物車資料永不過期，也無清理排程。

---

## 4. 訂單 `/api/orders`（全部需 JWT）

### 4.1 `POST /api/orders` — 由購物車建立訂單 ✅

| 欄位 | 必填 | 規則 |
|------|------|------|
| `recipientName` | ✅ | 非空 |
| `recipientEmail` | ✅ | 同註冊的 Email regex |
| `recipientAddress` | ✅ | 非空（超商取貨時填門市） |
| `deliveryMethod` | ❌ | `home`（預設）或 `cvs` |
| `isRemote` | ❌ | 布林，預設 `false`，僅限宅配 |
| `isUrgent` | ❌ | 布林，預設 `false`，僅限宅配 |

**驗證順序**：三欄位缺一 → 400 `VALIDATION_ERROR`「收件人姓名、Email 和地址為必填欄位」→ Email 格式 → 400「Email 格式不正確」→ 購物車為空 → 400 **`CART_EMPTY`**「購物車為空」→ 任一品項 `quantity > 當前庫存` → 400 **`STOCK_INSUFFICIENT`**「以下商品庫存不足：A, B」（列出所有不足商品名，以 `, ` 連接）→ 配送選項不合法（未知方式、非布林旗標、超商帶偏遠 / 急件）→ 400 `VALIDATION_ERROR`，購物車與庫存不變。

**Transaction（`db.transaction`，全成功或全回滾）**：
1. `INSERT orders`（`status` 取預設 `pending`，`total_amount` = Σ 單價 × 數量 + `shipping_fee`）。
2. 逐一 `INSERT order_items`（寫入 `product_name`、`product_price` **快照**）。
3. 逐一 `UPDATE products SET stock = stock - quantity`。
4. `DELETE FROM cart_items WHERE user_id = ?`（清空該使用者購物車）。

- **只讀取 `user_id` 的購物車**，訪客（session）購物車不會被下單。
- `order_no` 格式 `ORD-YYYYMMDD-XXXXX`（UTC 日期；5 碼為 uuid 前綴大寫）。
- 成功回 **201**：`data: { id, order_no, total_amount, shipping_fee, delivery_method, is_remote, is_urgent, status:'pending', items:[{product_name, product_price, quantity}], created_at }`，`message: '訂單建立成功'`。
- **`total_amount` 含運費**（規則見 ARCHITECTURE.md §7.5）。
- `recipient*` 以使用者輸入為準，與登入帳號資料無關。
- 沒有冪等機制：連點兩次若第一次已清空購物車，第二次會得到 `CART_EMPTY`；前端另以 `submitting` 旗標防連點。

### 4.2 `GET /api/orders` — 我的訂單 ✅

只回自己的訂單，`created_at DESC`，**不分頁**。欄位僅 `id, order_no, total_amount, status, created_at`，**不含 items**。`data: { orders }`。

### 4.3 `GET /api/orders/:id` — 訂單詳情 ✅

以 `id AND user_id` 查詢；不存在**或是別人的訂單**一律 404「訂單不存在」。回傳訂單全欄位 + `items`（`order_items` 全欄位）。

### 4.4 綠界付款（ECPay AIO，信用卡）🟡

本地端**收不到綠界 Server Notify**，因此付款結果由後端主動呼叫 `QueryTradeInfo/V5` 確認；部署到公開網址後，另可由 `POST /api/payments/ecpay/return` 接收綠界通知。

**`POST /api/orders/:id/ecpay/checkout`**：僅本人、`pending` 訂單（他人 404、非 pending 400 `INVALID_STATUS`）。每次呼叫建立一筆 `payments`（新 `MerchantTradeNo`，`EC`+英數 ≤20），回 `data: { action, fields, merchantTradeNo }`，前端以隱藏表單 POST 導轉綠界。`TotalAmount = total_amount`（含運費）。

**`POST /api/orders/:id/ecpay/verify`**：
- 已 `paid` → 直接回現況（冪等，不再查綠界）。
- 無任何付款紀錄 → 404。
- 對 `created` 狀態的 attempt 逐筆查詢；同一 attempt 10 秒內不可重查（429 `TOO_MANY_REQUESTS`），避免綠界 HTTP 403 封鎖 30 分鐘。
- 驗 CheckMacValue（timing-safe）、`MerchantTradeNo`、`TradeAmt == total_amount`；不符 → 502 `PAYMENT_MISMATCH`、狀態不變；查詢/驗簽失敗 → 502 `PAYMENT_QUERY_FAILED`。
- `TradeStatus=1` → 訂單 `paid`；`0` → `state: 'pending'`（信用卡可能延遲數分鐘，稍後再查）；`10200095` → 該 attempt `failed`，`state: 'failed_attempt'`，訂單仍 `pending` 可重新付款。
- 回 `data: { state, order }`。

**`POST /api/payments/ecpay/return`**（綠界 ReturnURL，不經 JWT）：驗 CheckMacValue（錯誤 → 400 `0|CheckMacValue Error`）→ 以 `MerchantTradeNo` 找 payment（找不到 → 400）→ `RtnCode=1` 且金額相符 → 訂單 `paid`，回純文字 `1|OK`；金額不符 → 400；`RtnCode≠1` → 該 attempt `failed`、訂單維持 `pending`。已 `paid` 重複通知冪等回 `1|OK`。

**狀態機**：`pending → paid`，或逾時 `pending → failed`。單次付款失敗不改訂單狀態。庫存在建單時扣除；超過 `ORDER_EXPIRY_MINUTES`（預設 1440）仍未付款時，`src/services/orderExpiry.js` 先向綠界查詢，確認未付款才標記 `failed` 並回補；查詢失敗則保留。server 啟動時與每 5 分鐘執行。
最近一次付款嘗試未滿期限者不處理。釋放後才完成的付款仍會結算為 `paid` 並重新扣庫存（庫存不足時記 log，需人工處理）。目前開放全部付款方式僅供 staging 測試。
**前端**：訂單頁「前往綠界付款」「查詢付款結果」；從綠界 `ClientBackURL` 回站（`?payment=check`）時自動查詢一次。
**測試**：測試信用卡 `4311-9522-2222-2222`、3D 驗證碼 `1234`；商店後台「模擬付款」不會讓 `TradeStatus` 變 1。

---

### 4.5 `GET /api/shipping/quote` — 運費試算 ✅（公開）

查詢參數：`subtotal`（必填，非負整數）、`deliveryMethod`、`isRemote`、`isUrgent`（`true` / `false`）、`address`。宅配地址屬離島（澎湖、金門、連江、綠島、蘭嶼、琉球、南海諸島郵遞區號）時，試算與建單都會自動加收偏遠費。回傳 `{ subtotal, baseFee, remoteSurcharge, urgentSurcharge, shippingFee, total, freeShippingThreshold }`；參數不合法 → 400 `VALIDATION_ERROR`。

---

## 5. 後台商品 `/api/admin/products`（JWT + admin）

所有端點先經 `authMiddleware` → `adminMiddleware`：無 token → 401；一般使用者 → 403 `FORBIDDEN`。

### 5.1 `GET /api/admin/products` ✅
與公開列表相同的分頁邏輯與回應結構（`page` 預設 1、`limit` 預設 10 上限 100，`created_at DESC`）。

### 5.2 `POST /api/admin/products` — 新增 ✅

| 欄位 | 必填 | 規則 |
|------|------|------|
| `name` | ✅ | truthy（空字串 → 400「name 為必填欄位」） |
| `price` | ✅ | **必須是 JSON 整數**且 > 0（字串 `"500"`、小數 → 400「price 必須為正整數」） |
| `stock` | ✅ | **必須是 JSON 整數**且 ≥ 0（400「stock 必須為非負整數」） |
| `description` | ❌ | 缺省存 `NULL` |
| `image_url` | ❌ | 缺省存 `NULL` |

成功回 **201**，`data` 為完整商品列，`message: '商品新增成功'`。

### 5.3 `PUT /api/admin/products/:id` — 更新 ✅（部分更新語意）

- 商品不存在 → 404。
- **只更新有出現在 body 的欄位**（`undefined` 保留原值），即雖用 PUT 但行為接近 PATCH；`updated_at` 設為 `datetime('now')`。
- 驗證：`name` 若出現且 `trim()` 後為空 → 400「商品名稱不能為空」；`price` 出現須為正整數；`stock` 出現須為非負整數。
- ⚠️ `name` 若傳**非字串**（如數字、`null`）會在 `name.trim()` 拋 TypeError → 走 `errorHandler` 回 **500**。
- 可傳 `description: null` / `image_url: null` 以清空欄位（`!== undefined` 即採用）。
- 成功回 200，`message: '商品更新成功'`。

### 5.4 `DELETE /api/admin/products/:id` — 刪除 ✅

1. 不存在 → 404。
2. 若該商品存在於**任何 `pending` 訂單**的 `order_items` → **409 `CONFLICT`**「此商品存在未完成的訂單，無法刪除」。
3. 同一 transaction 內先刪除相關 `cart_items`，再 `DELETE FROM products`。成功回 200「商品刪除成功」。

- 已 `paid` / `failed` 訂單的歷史不受影響（`order_items.product_id` 無 FK，且有名稱 / 價格快照）。

---

## 6. 後台訂單 `/api/admin/orders`（JWT + admin）

### 6.1 `GET /api/admin/orders` ✅

| 查詢參數 | 預設 | 規則 |
|----------|------|------|
| `page` / `limit` | 1 / 10 | 同商品列表（limit 夾 1~100） |
| `status` | 無 | 僅 `pending` / `paid` / `failed` 有效；**其他值被靜默忽略（回傳全部）**，不報錯 |

回傳**所有使用者**的訂單（`SELECT * FROM orders`，`created_at DESC`），`data: { orders, pagination }`；列表不含 items、不含使用者資料。

### 6.2 `GET /api/admin/orders/:id` ✅

回傳訂單全欄位 + `items` + `user: { name, email }`（使用者已不存在時 `user: null`）。不存在 → 404「訂單不存在」。

後台**不能修改**訂單狀態，也不能出貨 / 退款（唯讀）。

---

## 7. 前端頁面行為

| 頁面 | 認證要求 | 行為重點 |
|------|----------|---------|
| `/` 首頁 | 無 | Hero + 精選區（取列表前 4 筆，搭配前端寫死的 4 張精選圖 `featuredImages`）+ 商品格（9 筆/頁，頁碼按鈕）+ 品牌賣點（含「宅配滿額免基本運費」文案）；卡片「加入購物車」`quantity:1`，防連點旗標 `_adding`；點卡片進詳情 |
| `/products/:id` | 無 | 取詳情；API 失敗一律顯示 notFound；數量選擇器上限 = `stock`；加入購物車後徽章 +1 |
| `/cart` | 無（訪客可用） | 以宅配試算運費並顯示免基本運費進度（門檻 1,500）、數量 ± 按鈕（呼叫 PATCH，後端錯誤只顯示「更新數量失敗」）、刪除前確認視窗；「前往結帳」未登入 → `/login?redirect=/checkout` |
| `/checkout` | 前端 `requireAuth` | 載入購物車（空或失敗 → 導回 `/cart`）；表單三欄驗證；選配送方式與偏遠 / 急件（超商時隱藏）；顯示試算的小計 / 運費 / 總計，試算完成前不可送出；送出成功導向 `/orders/:id` |
| `/login` | 無 | 登入 / 註冊分頁；成功後 `Auth.login`，導向 `?redirect=` 參數或 `/`（**未檢查 redirect 是否為站內路徑**） |
| `/orders` | 前端 `requireAuth` | 我的訂單列表（狀態標籤：待付款 / 已付款 / 付款失敗） |
| `/orders/:id` | 前端 `requireAuth` | 訂單詳情；`status==='pending'` 才顯示「前往綠界付款」「查詢付款結果」按鈕；從綠界 `ClientBackURL` 回站（`?payment=check`）時自動呼叫 verify；結果橫幅依 verify 回傳的 `state` 顯示 |
| `/admin/products` | 前端 `requireAdmin` | 商品表格 + 分頁（10/頁）+ 新增/編輯 modal + 刪除確認；前端驗證 `name` 非空且 `price > 0`；儲存 / 刪除錯誤只顯示通用訊息（不顯示 409 原因） |
| `/admin/orders` | 前端 `requireAdmin` | 訂單表格 + 狀態篩選下拉（切換即重載第 1 頁）+ 分頁 + 詳情 modal |
| 404 | 無 | 非 `/api` 的未知路徑 |

> 前端的認證檢查只是導覽用途；繞過它只會得到空頁面，資料仍受 API 保護。

---

## 8. 未實作 / 後續可擴充（Roadmap 候選）

- ECPay 金流與付款回呼（含驗簽、冪等處理）
- 後台訂單狀態管理、出貨流程
- 密碼重設、Email 驗證、rate limiting
- Swagger UI 掛載

新增功能請依 [DEVELOPMENT.md 的計畫歸檔流程](./DEVELOPMENT.md#計畫歸檔流程) 先建立計畫文件。
