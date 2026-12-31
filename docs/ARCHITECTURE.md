# ARCHITECTURE.md — 系統架構

> 花漾生活 Flower Life：花卉電商 Demo。Express 4 + better-sqlite3 + EJS + Vue 3（CDN）+ Tailwind CSS 4。
> 後端同時提供 REST API（`/api/*`）與伺服器端渲染的頁面殼（`/`、`/admin/*`），頁面資料皆由前端 JS 呼叫 API 取得。

---

## 1. 目錄結構（每個檔案的用途）

```
.
├── server.js                    # 進入點：讀取 PORT、檢查 JWT_SECRET、app.listen；同時 export app 供測試使用
├── app.js                       # Express app 組裝（middleware、路由掛載、404、錯誤處理）；不 listen
├── swagger-config.js            # swagger-jsdoc 設定（OpenAPI 3.0.3、bearerAuth / sessionId 兩種 securityScheme）
├── generate-openapi.js          # 掃描 src/routes/*.js 的 @openapi JSDoc，輸出專案根目錄 openapi.json
├── vitest.config.js             # Vitest 設定：globals、檔案依序執行、不平行
├── package.json                 # scripts 與依賴
├── .env / .env.example          # 環境變數（.env 不入版控）
├── database.sqlite(+ -wal/-shm) # SQLite 資料庫檔（執行期自動建立；WAL 模式會產生 -wal / -shm）
├── .claude/settings.json        # Claude Code 權限與 sandbox 設定
│
├── src/
│   ├── database.js              # 開啟 DB、PRAGMA、建表、種子資料；export 單例 db（better-sqlite3 Database）
│   ├── services/cartMerge.js     # 訪客購物車併入會員
│   ├── services/orderExpiry.js   # 逾時未付款：查綠界 → 標記 failed、回補庫存
│   ├── utils/
│   │   └── shipping.js          # 運費規則唯一來源（純函式，不碰 DB / HTTP）
│   ├── middleware/
│   │   ├── authMiddleware.js    # 強制 JWT 驗證；成功後寫入 req.user
│   │   ├── adminMiddleware.js   # 檢查 req.user.role === 'admin'（必須接在 authMiddleware 之後）
│   │   ├── sessionMiddleware.js # 全域；把 X-Session-Id header 寫入 req.sessionId（訪客購物車用）
│   │   └── errorHandler.js      # 全域錯誤處理，統一回應格式、避免洩漏內部訊息
│   ├── services/
│   │   ├── ecpay.js             # 綠界 AIO：CheckMacValue、buildAioForm、queryTradeInfo
│   │   └── paymentSettlement.js # 付款成功結算（金額比對 + payments/orders transaction 更新），verify 與 ReturnURL 共用
│   └── routes/
│       ├── authRoutes.js        # /api/auth：register / login / profile
│       ├── productRoutes.js     # /api/products：公開商品列表與詳情
│       ├── cartRoutes.js        # /api/cart：雙模式認證購物車（內含 dualAuth、getOwnerCondition）
│       ├── orderRoutes.js       # /api/orders：建立訂單、列表、詳情、綠界付款（checkout / verify）
│       ├── paymentRoutes.js     # /api/payments：綠界 ReturnURL 通知（POST /ecpay/return，不經 JWT，回純文字 1|OK）
│       ├── shippingRoutes.js    # /api/shipping：公開的運費試算（GET /quote）
│       ├── adminProductRoutes.js# /api/admin/products：後台商品 CRUD
│       ├── adminOrderRoutes.js  # /api/admin/orders：後台訂單列表（可篩狀態）與詳情
│       └── pageRoutes.js        # 頁面路由（EJS 渲染），非 /api
│
├── views/                       # EJS 模板
│   ├── layouts/
│   │   ├── front.ejs            # 前台外殼：header + <%- body %> + footer + 共用 script
│   │   └── admin.ejs            # 後台外殼：admin-header + sidebar + body；載入時執行 Auth.requireAdmin()
│   ├── partials/                # head / header（含手機選單）/ footer / icon（lucide SVG，`include('icon',{name,cls})`）/ notification / admin-header / admin-sidebar
│   └── pages/                   # 各頁面內容（皆以 <div id="app"> 作為 Vue 掛載點）
│       ├── index.ejs, product-detail.ejs, cart.ejs, checkout.ejs,
│       │   login.ejs, orders.ejs, order-detail.ejs, 404.ejs
│       └── admin/products.ejs, admin/orders.ejs
│
└── public/                      # 靜態資源（express.static）
    ├── css/input.css            # Tailwind 4 入口 + @theme 自訂色票（`rose-*` 供後台、`fl-*` 供改版後前台）+ 共用 class（page-x、btn-primary、btn-outline、field-input、stepper）
    ├── css/output.css           # 建置產物（.gitignore 忽略；由 npm run css:build 產生）
    ├── stylesheets/style.css    # Express generator 殘留的舊樣式，目前未被任何模板引用
    └── js/
        ├── auth.js              # 全域 Auth 物件：localStorage 的 token / user / sessionId
        ├── api.js               # 全域 apiFetch()：自動帶 Authorization + X-Session-Id，401 自動登出
        ├── notification.js      # 全域 Notification.show()：右上角 toast（注意：會遮蔽瀏覽器原生 Notification）
        ├── header-init.js       # 前台 header 初始化：登入狀態導覽、購物車徽章
        └── pages/               # 每頁一支 Vue 3 createApp 腳本，檔名 = pageRoutes 的 pageScript
            ├── index.js, product-detail.js, cart.js, checkout.js, login.js,
            │   orders.js, order-detail.js
            └── admin-products.js, admin-orders.js
```

測試位於 `tests/`，詳見 [TESTING.md](./TESTING.md)。

---

## 2. 啟動流程

1. `node server.js`（`npm run dev:server`）或 `npm start`（先 `css:build` 再 `node server.js`）。
2. `server.js` `require('./app')`。
3. `app.js` 第一行 `require('dotenv').config()` 載入 `.env` → **所有 `process.env` 依賴必須在此之後讀取**。
4. `require('./src/database')`：
   1. 以 `DB_PATH` 開啟 DB；未設定時為專案根目錄 `database.sqlite`（測試設為 `:memory:`）。
   2. `PRAGMA journal_mode = WAL`、`PRAGMA foreign_keys = ON`。
   3. `CREATE TABLE IF NOT EXISTS` 建立 6 張表（users、products、cart_items、orders、order_items、payments）。
   4. `seedAdminUser()`：若 `ADMIN_EMAIL` 不存在於 `users` 才建立（`role='admin'`，name `'Admin'`）。`NODE_ENV === 'test'` 時 bcrypt salt rounds = 1，否則 10。
   5. `seedProducts()`：`products` 表為空才寫入 8 筆花卉商品（transaction 內批次寫入）。
5. 設定 view engine（EJS，`views/`），掛載靜態資源 `public/`。
6. 全域 middleware 順序（**順序有意義**）：
   `express.static` → `cors({ origin: FRONTEND_URL || 'http://localhost:3001' })` → `express.json()` → `express.urlencoded({ extended:false })` → `sessionMiddleware`。
7. 掛載 API 路由 → 頁面路由 → 404 handler → `errorHandler`。
8. 回到 `server.js`：僅在 `require.main === module`（直接執行）時才檢查 `JWT_SECRET`（缺少則 `process.exit(1)`）並 `listen(PORT || 3001)`。
   **被測試 `require` 時不會檢查也不會 listen**，所以測試依賴 `.env` 內已有 `JWT_SECRET`。

> ⚠️ `JWT_SECRET` 缺少時，若不是用 `node server.js` 啟動（例如測試），`jwt.sign` 會在執行期才拋錯 → 500。

---

## 3. 路由總覽

### 3.1 API 路由

| 前綴 | 檔案 | 認證 | 說明 |
|------|------|------|------|
| `/api/auth` | `authRoutes.js` | `register`/`login` 公開；`profile` 需 JWT | 註冊、登入、取得個人資料 |
| `/api/products` | `productRoutes.js` | 公開 | 商品列表（分頁）、商品詳情 |
| `/api/cart` | `cartRoutes.js` | **雙模式**：JWT 或 `X-Session-Id` | 購物車 CRUD |
| `/api/orders` | `orderRoutes.js` | JWT（`router.use(authMiddleware)`） | 建單、列表、詳情、綠界付款（checkout / verify） |
| `/api/payments` | `paymentRoutes.js` | **不使用 JWT**（以 CheckMacValue 驗證來源） | 綠界 ReturnURL 付款通知 |
| `/api/shipping` | `shippingRoutes.js` | 公開 | 運費試算（唯讀） |
| `/api/admin/products` | `adminProductRoutes.js` | JWT + admin | 後台商品 CRUD |
| `/api/admin/orders` | `adminOrderRoutes.js` | JWT + admin | 後台訂單列表 / 詳情 |

掛載順序（`app.js`）：`/api/auth` → `/api/admin/products` → `/api/admin/orders` → `/api/products` → `/api/cart` → `/api/orders` → `/api/payments` → `/api/shipping`。
`/api/admin/*` 比 `/api/products` 先掛載，兩者前綴不重疊所以無衝突；新增路由時請避免前綴互相包含。

### 3.2 頁面路由（`pageRoutes.js`，掛在 `/`）

| 路徑 | 模板 | pageScript | 備註 |
|------|------|-----------|------|
| `/` | `pages/index` | `index` | 首頁 + 商品列表（每頁 8 筆） |
| `/products/:id` | `pages/product-detail` | `product-detail` | `productId` 以 `data-product-id` 傳給前端 |
| `/cart` | `pages/cart` | `cart` | |
| `/checkout` | `pages/checkout` | `checkout` | 前端 `Auth.requireAuth()` |
| `/login` | `pages/login` | `login` | 支援 `?redirect=` |
| `/orders` | `pages/orders` | `orders` | 前端 `Auth.requireAuth()` |
| `/orders/:id` | `pages/order-detail` | `order-detail` | `data-order-id`、`data-payment-result`（來自 `?payment=`） |
| `/admin/products` | `pages/admin/products` | `admin-products` | `currentPath` 供 sidebar 高亮 |
| `/admin/orders` | `pages/admin/orders` | `admin-orders` | |

**頁面路由本身沒有任何伺服器端認證**。保護只發生在瀏覽器（`Auth.requireAuth` / `Auth.requireAdmin`，僅為 UX）；真正的授權由 API 層強制。因此任何人都能取得 `/admin/*` 的 HTML 殼，但拿不到資料。

**渲染方式（兩段式）**：`renderFront` / `renderAdmin` 先把 `pages/*` 渲染成字串 `body`，再把 `body` 以 `<%- body %>` 嵌入 `layouts/front|admin`。
（`renderFront` 傳入的 `layout: 'front'` 選項對 EJS 無作用，僅為殘留。）
`title` 由 `partials/head.ejs` 組成 `「${title} - 花漾生活」`；`pageScript` 決定載入 `/js/pages/<pageScript>.js`。

### 3.3 404

- 路徑以 `/api` 開頭 → JSON `{ data:null, error:'NOT_FOUND', message:'找不到該路徑' }`（HTTP 404）。
- 其他 → 渲染 `pages/404` 於 `front` layout。

---

## 4. 統一回應格式

**所有 API 一律回傳三個欄位**：`data`、`error`、`message`。

成功：

```json
{ "data": { "...": "..." }, "error": null, "message": "成功" }
```

失敗：

```json
{ "data": null, "error": "VALIDATION_ERROR", "message": "email、password、name 為必填欄位" }
```

分頁（商品列表、後台商品、後台訂單）：

```json
{
  "data": {
    "products": [],
    "pagination": { "total": 8, "page": 1, "limit": 10, "totalPages": 1 }
  },
  "error": null,
  "message": "成功"
}
```

### 4.1 `error` 代碼一覽

| error | HTTP | 出現位置 |
|-------|------|---------|
| `VALIDATION_ERROR` | 400 | 所有必填 / 格式 / 型別驗證失敗 |
| `UNAUTHORIZED` | 401 | 無 / 無效 / 過期 token；使用者已被刪除；帳密錯誤；購物車兩種身分皆缺 |
| `FORBIDDEN` | 403 | 非 admin 存取後台 |
| `TOO_MANY_REQUESTS` | 429 | ECPay verify 同一付款嘗試 10 秒內重複查詢 |
| `PAYMENT_MISMATCH` / `PAYMENT_QUERY_FAILED` | 502 | ECPay 查詢結果與訂單不符 / 查詢失敗或驗簽失敗（訂單狀態不變） |
| `NOT_FOUND` | 404 | 資源不存在（含他人的訂單 / 購物車項目、未知 `/api` 路徑） |
| `CONFLICT` | 409 | Email 已註冊；商品有 pending 訂單無法刪除 |
| `STOCK_INSUFFICIENT` | 400 | 購物車 / 下單庫存不足 |
| `CART_EMPTY` | 400 | 下單時購物車為空 |
| `INVALID_STATUS` | 400 | 付款時訂單不是 `pending` |
| `INTERNAL_ERROR` | 任意 | **`errorHandler` 對所有未捕捉錯誤一律使用此代碼**（即使 HTTP 是 400/404） |

### 4.2 `errorHandler` 行為（`src/middleware/errorHandler.js`）

- 以 `err.status || err.statusCode || 500` 決定 HTTP 狀態。
- `500` → message 固定 `'伺服器內部錯誤'`（不洩漏細節）。
- 非 500：`err.isOperational === true` 才回 `err.message`；否則查 `SAFE_MESSAGES`（400/401/403/404/409/422/429），查不到為 `'請求處理失敗'`。
- `error` 欄位恆為 `'INTERNAL_ERROR'`。
- 常見觸發：`express.json()` 解析失敗（body 為壞掉的 JSON）→ 400 +「請求格式錯誤」；程式內 `throw`（例如 SQLite 約束錯誤）→ 500。
- 錯誤只 `console.error('Unhandled error:', err.message)`，沒有結構化日誌。

---

## 5. 認證與授權機制

### 5.1 JWT

| 項目 | 值 |
|------|----|
| 演算法 | HS256（驗證時明確限制 `algorithms: ['HS256']`） |
| 簽章金鑰 | `process.env.JWT_SECRET` |
| 有效期 | `expiresIn: '7d'`（註冊與登入皆同） |
| Payload | `{ userId, email, role, iat, exp }` |
| 傳遞方式 | `Authorization: Bearer <token>` |
| 簽發位置 | `POST /api/auth/register`、`POST /api/auth/login`（`authRoutes.js`） |

> ⚠️ **`role` 寫在 token 內**。管理員降權 / 升權後，舊 token 在到期前仍帶舊 role；目前沒有 refresh 或黑名單機制。
> ⚠️ 沒有登出 API，登出 = 前端刪除 localStorage。

### 5.2 `authMiddleware`（強制認證）

1. 無 `Authorization` 或不是 `Bearer ` 開頭 → 401「請先登入」。
2. `jwt.verify` 失敗（簽章錯誤 / 過期 / 演算法不符）→ 401「Token 無效或已過期」。
3. 以 `decoded.userId` 查 `users` 表；**不存在 → 401「使用者不存在，請重新登入」**（防止已刪除帳號的 token 繼續使用）。
4. 通過 → `req.user = { userId, email, role }`（role 取自 token，**不重新查 DB**）。

### 5.3 `adminMiddleware`

`req.user` 不存在或 `role !== 'admin'` → 403 `FORBIDDEN`「權限不足」。
**必須放在 `authMiddleware` 後**；後台路由皆以 `router.use(authMiddleware, adminMiddleware)` 套用整個 router。

### 5.4 雙模式認證（購物車專用 `dualAuth`，定義於 `cartRoutes.js`）

```
有 Authorization: Bearer ...？
 ├─ 是 → 驗證 JWT
 │       ├─ 失敗 / 使用者不存在 → 401（立即回應，**不會**退回 session 模式）
 │       └─ 成功 → req.user 設定 → next()
 └─ 否 → req.sessionId（來自 X-Session-Id）存在？
         ├─ 是 → next()（訪客模式）
         └─ 否 → 401「請提供有效的登入 Token 或 X-Session-Id」
```

`getOwnerCondition(req)`：有 `req.user` → `{ field:'user_id', value:userId }`；否則 `{ field:'session_id', value:sessionId }`。
所有購物車 SQL 都用 `` `... WHERE ${owner.field} = ?` `` 組字串（`field` 只可能是這兩個固定字面值，**無注入風險，但新增邏輯時不可把使用者輸入塞進 field**）。

> ⚠️ 前端 `apiFetch` **永遠同時帶** `Authorization`（若已登入）與 `X-Session-Id`；伺服器端有 JWT 時優先 JWT。

### 5.5 `sessionMiddleware`

僅把 `req.headers['x-session-id']` 複製到 `req.sessionId`；**不驗證格式、不查表、不簽章**。Session ID 本質上是「知道就能存取」的 bearer secret，由前端 `crypto.randomUUID()` 產生並存 `localStorage('flower_session_id')`。

### 5.6 CORS

`cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3001' })`——只允許單一來源。
`.env.example` 預設 `FRONTEND_URL=http://localhost:5173`（為分離式前端預留）；本專案前端與後端同源（3001），同源請求不受 CORS 影響。若改由別的 origin 呼叫 API，必須調整 `FRONTEND_URL`。

### 5.7 前端認證輔助（`public/js/auth.js`）

| localStorage key | 內容 |
|------------------|------|
| `flower_token` | JWT 字串 |
| `flower_user` | `JSON.stringify({ id, email, name, role })` |
| `flower_session_id` | 訪客 UUID，首次呼叫 `getSessionId()` 時產生 |

`Auth.requireAuth()` 未登入 → 跳 `/login?redirect=<目前路徑>`；`Auth.requireAdmin()` 非 admin → 跳 `/login`（**沒有 redirect**）。
`apiFetch` 遇 **任何** HTTP 401（含登入時密碼錯誤）都會清除 token/user 並導向 `/login`，並回傳 `undefined`。

---

## 6. 資料庫 Schema

引擎：SQLite（`better-sqlite3`，**同步 API**）。ID 一律為 `uuid v4` 字串（`TEXT PRIMARY KEY`）。時間欄位為 UTC 字串 `YYYY-MM-DD HH:MM:SS`（`datetime('now')`）。金額一律為 **整數新台幣**（無小數）。
連線設定：`journal_mode = WAL`、`foreign_keys = ON`。

### 6.1 `users`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | uuid |
| `email` | TEXT | UNIQUE NOT NULL | **區分大小寫**，不做 normalize |
| `password_hash` | TEXT | NOT NULL | bcrypt hash（註冊 10 rounds；測試環境種子 admin 為 1 round） |
| `name` | TEXT | NOT NULL | |
| `role` | TEXT | NOT NULL DEFAULT `'user'`，`CHECK(role IN ('user','admin'))` | |
| `created_at` | TEXT | NOT NULL DEFAULT `datetime('now')` | |

### 6.2 `products`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | |
| `name` | TEXT | NOT NULL | |
| `description` | TEXT | 可 NULL | |
| `price` | INTEGER | NOT NULL，`CHECK(price > 0)` | |
| `stock` | INTEGER | NOT NULL DEFAULT 0，`CHECK(stock >= 0)` | 下單時直接 `stock = stock - ?`，CHECK 為最後防線 |
| `image_url` | TEXT | 可 NULL | |
| `created_at` | TEXT | NOT NULL DEFAULT now | 列表排序依據（DESC） |
| `updated_at` | TEXT | NOT NULL DEFAULT now | 僅 `PUT` 時更新為 `datetime('now')` |

### 6.3 `cart_items`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | |
| `session_id` | TEXT | 可 NULL | 訪客擁有者（與 `user_id` 二擇一） |
| `user_id` | TEXT | 可 NULL，FK → `users(id)` | 登入使用者擁有者 |
| `product_id` | TEXT | NOT NULL，FK → `products(id)` | |
| `quantity` | INTEGER | NOT NULL DEFAULT 1，`CHECK(quantity > 0)` | |

- **沒有** `(owner, product_id)` 的 UNIQUE 約束；「同商品累加」完全靠應用層先查再更新。
- `session_id` **沒有** FK、沒有索引。
- FK 無 `ON DELETE` 子句 → 預設 `NO ACTION`：刪除商品前必須先刪除相關 `cart_items`；`DELETE /api/admin/products/:id` 已在同一 transaction 內處理（見 FEATURES.md §5.4）。

### 6.4 `orders`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | |
| `order_no` | TEXT | UNIQUE NOT NULL | 格式 `ORD-YYYYMMDD-XXXXX`（UTC 日期 + uuid 前 5 碼大寫，可含 A-F、0-9） |
| `user_id` | TEXT | NOT NULL，FK → `users(id)` | |
| `recipient_name` | TEXT | NOT NULL | |
| `recipient_email` | TEXT | NOT NULL | |
| `recipient_address` | TEXT | NOT NULL | |
| `total_amount` | INTEGER | NOT NULL | **商品小計 + 運費** |
| `shipping_fee` | INTEGER | NOT NULL DEFAULT 0 | 下單當下的運費快照（含附加費） |
| `delivery_method` | TEXT | NOT NULL DEFAULT `'home'` | `home` 宅配 / `cvs` 超商取貨 |
| `is_remote` | INTEGER | NOT NULL DEFAULT 0 | 偏遠地區（0 / 1） |
| `is_urgent` | INTEGER | NOT NULL DEFAULT 0 | 當日急件（0 / 1） |
| `status` | TEXT | NOT NULL DEFAULT `'pending'`，`CHECK(status IN ('pending','paid','failed'))` | |
| `created_at` | TEXT | NOT NULL DEFAULT now | |

`orders` 沒有 `updated_at`、沒有付款時間、沒有付款方式 / 交易編號欄位。

### 6.5 `order_items`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | |
| `order_id` | TEXT | NOT NULL，FK → `orders(id)` | |
| `product_id` | TEXT | NOT NULL | **無 FK**（商品刪除後訂單歷史仍保留） |
| `product_name` | TEXT | NOT NULL | **下單當下的快照** |
| `product_price` | INTEGER | NOT NULL | **下單當下的單價快照** |
| `quantity` | INTEGER | NOT NULL | |

訂單明細保存名稱與單價快照，之後商品改名 / 改價 / 刪除都不影響歷史訂單。

### 6.6 `payments`

| 欄位 | 型別 | 約束 | 說明 |
|------|------|------|------|
| `id` | TEXT | PRIMARY KEY | |
| `order_id` | TEXT | NOT NULL，FK → `orders(id)` | 一張訂單可有多筆付款嘗試 |
| `merchant_trade_no` | TEXT | UNIQUE NOT NULL | 送綠界的 `MerchantTradeNo`（`EC`+英數，≤20 字元） |
| `status` | TEXT | NOT NULL DEFAULT `'created'`，`CHECK(status IN ('created','paid','failed'))` | |
| `trade_no` | TEXT | | 綠界交易編號，付款成功後寫入 |
| `payment_type` | TEXT | | 綠界付款方式，付款成功後寫入 |
| `trade_amt` | INTEGER | | 綠界回報金額，付款成功後寫入 |
| `last_queried_at` | TEXT | | 最近一次 `QueryTradeInfo` 時間（verify 10 秒節流用） |
| `created_at` | TEXT | NOT NULL DEFAULT now | |

- 以 `CREATE TABLE IF NOT EXISTS` 建立，舊 DB 不需重建。
- 狀態由兩處寫入：`verify`（主動查詢）與 `/api/payments/ecpay/return`（綠界通知），成功結算共用 `paymentSettlement.settlePaid`。

### 6.7 關聯圖

```
users 1───* cart_items *───1 products
users 1───* orders 1───* order_items ·····(product_id, 無 FK)····· products
                  1───* payments
```

### 6.8 種子資料

- Admin：`ADMIN_EMAIL`（預設 `admin@hexschool.com`）/ `ADMIN_PASSWORD`（預設 `12345678`），僅在該 email 不存在時建立（**之後改 .env 密碼不會更新既有帳號**）。
- 商品 8 筆（粉色玫瑰花束 1680、白色百合花禮盒 1280、繽紛向日葵花束 980、紫色鬱金香盆栽 750、乾燥花藝術花圈 1450、迷你多肉組合盆 580、經典紅玫瑰花束 3980、季節鮮花訂閱 890），僅在 `products` 表為空時寫入。
  8 筆在同一秒內插入，`created_at` 相同 → `ORDER BY created_at DESC` 的相對順序在 SQLite 中不保證穩定。

### 6.9 資料庫變更注意

沒有 migration 框架。`CREATE TABLE IF NOT EXISTS` **不會修改既有表**；`addShippingColumns()` 於啟動時偵測 `orders` 缺欄才 `ALTER TABLE` 補上（舊訂單運費為 0、總額不變）。其他結構異動需比照撰寫，或刪除 `database.sqlite*` 重建。

---

## 7. 核心資料流

### 7.1 訪客加入購物車 → 登入 → 結帳

```
[瀏覽器] 首頁點「加入購物車」
   │  apiFetch POST /api/cart  Headers: X-Session-Id: <uuid>（尚未登入無 Authorization）
   ▼
sessionMiddleware → req.sessionId
dualAuth → 無 Bearer、有 sessionId → 通過
getOwnerCondition → session_id
   ▼
cart_items 寫入 (session_id=<uuid>, user_id=NULL)

[瀏覽器] 購物車頁點「前往結帳」 → 未登入 → /login?redirect=/checkout
   ▼ 登入成功：Auth.login(token,user) → 導向 redirect
[瀏覽器] /checkout → GET /api/cart（現在帶 Bearer → 查 user_id）
   → 訪客時期的項目已併入會員
```

> 登入 / 註冊時 `mergeGuestCart` 會把 session 項目併入會員，所以實際上 items 不會是空的。

### 7.2 建立訂單（`POST /api/orders`）

```
authMiddleware → req.user
驗證 recipientName/Email/Address（必填 + Email 格式）
SELECT cart_items JOIN products WHERE user_id = ?
   ├─ 空 → 400 CART_EMPTY
   └─ 任一項 quantity > product.stock → 400 STOCK_INSUFFICIENT（列出商品名）
subtotal = Σ price × quantity
shippingFee = calculateShipping({ subtotal, deliveryMethod, isRemote, isUrgent })
   └─ 選項不合法 → 400 VALIDATION_ERROR
totalAmount = subtotal + shippingFee
db.transaction:
   INSERT orders (status 預設 pending)
   for each item: INSERT order_items(快照) ; UPDATE products SET stock = stock - qty
   DELETE FROM cart_items WHERE user_id = ?
回 201
```

`better-sqlite3` 為同步呼叫，且整個 handler 沒有 `await`，單一 Node 程序內「檢查庫存 → transaction」不會被其他請求插入，所以不需額外鎖。**若未來改為多程序部署或改用非同步 DB driver，這段需改為在 transaction 內重新檢查庫存**。

### 7.3 付款（ECPay AIO + 主動查詢）

```
order-detail（pending）→「前往綠界付款」
   → POST /api/orders/:id/ecpay/checkout   建立 payments(MerchantTradeNo)，回簽章表單
   → 瀏覽器 form POST 至綠界 AioCheckOut/V5 付款
   → 綠界 ClientBackURL 導回 /orders/:id?payment=check
   → POST /api/orders/:id/ecpay/verify     後端 QueryTradeInfo/V5 → 驗簽/金額 → paid

（公開網址環境）綠界 Server → POST /api/payments/ecpay/return   驗 CheckMacValue + 金額 → paid，回純文字 1|OK
```

- 本地端收不到綠界 Server Notify（`ReturnURL` 指向 `/api/payments/ecpay/return`，但 localhost 不可達），本地結果靠主動查詢；部署到公開網址後，綠界通知會走同一套結算邏輯（`paymentSettlement.settlePaid`），兩條路徑冪等。
- `payments` 表（`order_id`、`merchant_trade_no UNIQUE`、`status created|paid|failed`、`trade_no`、`payment_type`、`trade_amt`、`last_queried_at`）一訂單可多筆嘗試；`CREATE TABLE IF NOT EXISTS`，舊 DB 不需重建。
- 模擬付款已移除；失敗/放棄 → 訂單維持 `pending`，可重新付款。
- 程式：`src/services/ecpay.js`（CheckMacValue、`buildAioForm`、`queryTradeInfo`）、`src/services/paymentSettlement.js`、`src/routes/orderRoutes.js`、`src/routes/paymentRoutes.js`。

### 7.4 金流整合現況（ECPay）

已讀取的環境變數：`ECPAY_MERCHANT_ID`、`ECPAY_HASH_KEY`、`ECPAY_HASH_IV`、`ECPAY_ENV`（`production` 才用正式網址，否則 staging）、`BASE_URL`（組 `ClientBackURL`）。HashKey/IV 只在後端。
`ChoosePayment=ALL`；信用卡與網路 ATM 已在 staging 實測。
**未實作**：OrderResultURL、取號類付款（ATM 虛擬帳號 / 超商）的取號結果處理、退款、排程補查。切到正式環境前務必改用專屬商店金鑰並依 skill `guides/16` 檢查。
**已實測（2026-12-09，staging）**：QueryTradeInfo 回應為 URL-encoded `key=value&...`，`CheckMacValue`（SHA256）驗證通過，查詢不需帶 `EncryptType`。尚未以真實刷卡的已付款交易驗證 `TradeStatus=1` 分支。

### 7.5 運費（`src/utils/shipping.js`）

| 項目 | 金額 | 條件 |
|------|------|------|
| 宅配基本運費 | 120 | 小計 ≥ 1,500 免收 |
| 超商取貨 | 60 | 固定收取，不受滿額免運影響 |
| 偏遠地區 | +200 | 僅宅配，免運時仍收 |
| 當日急件 | +250 | 僅宅配，免運時仍收 |

- 建單（`POST /api/orders`）與試算（`GET /api/shipping/quote`）呼叫同一個 `calculateShipping`。
- 前台購物車與結帳頁只顯示試算回傳值；切換選項時以遞增序號丟棄過期回應。
- `total_amount` 含運費，綠界刷卡與付款比對沿用 `total_amount`。
- 急件由使用者勾選；偏遠可勾選，離島地址（`isRemoteAddress`）則由後端自動加收。
- 頁面文案的金額由 `app.locals.shipping`（同一模組）帶入。

---

## 8. 前端架構

- 無打包工具。每頁 `layout` 載入：Vue 3 全域建置（`https://unpkg.com/vue@3/dist/vue.global.prod.js`，**未鎖版本**）→ `auth.js` → `api.js` → `notification.js` →（前台）`header-init.js` → `/js/pages/<pageScript>.js`。
- 全域物件：`Auth`、`apiFetch`、`Notification`（會覆蓋瀏覽器原生 `Notification`，勿在頁面腳本使用原生 Web Notification API）。
- 每頁腳本使用 `const { createApp, ref, ... } = Vue; createApp({ setup() {...} }).mount('#app')`；伺服器資料經 `data-*` 屬性傳入（`dataset.productId` / `orderId` / `paymentResult`）。
- Vue 模板直接寫在 EJS 內，用 `{{ }}`；EJS 的輸出標籤是 `<%= %>`，兩者不衝突。
- 樣式：Tailwind CSS 4（`@tailwindcss/cli`），`public/css/input.css` 的 `@theme` 定義色票：`rose-primary #C4727F`、`rose-dark #A85B67`、`rose-light #E8A5AE`、`apricot #D4956A`、`sage #7EA584`、`cream #FBF8F4`、`blush #FFF1EC`、`rose-bg #FDEAE4`、`text-primary #2C2A28`、`text-secondary #6B6560`、`text-muted #9A948E`。
  **新增 / 修改 class 後必須重新建置 `output.css`**（`npm run dev:css` 監看或 `npm run css:build`）。字型：Google Fonts 的 Noto Sans TC / Noto Serif TC。
- 購物車徽章（`#cart-badge`）：頁面載入時顯示「品項數」（不同商品數，非總數量）；首頁 / 商品詳情加入購物車後以 +1 方式即時遞增（即使是累加既有品項也 +1，與初始值語意不一致，下次載入才校正）。

---

## 9. API 文件（OpenAPI）

每個路由處理函式上方有 `@openapi` JSDoc。`npm run openapi` 執行 `generate-openapi.js`，輸出專案根目錄 `openapi.json`（`.gitignore` **未**忽略它）。**專案沒有掛載 Swagger UI**，spec 僅供匯入其他工具。格式規範見 [DEVELOPMENT.md](./DEVELOPMENT.md)。
