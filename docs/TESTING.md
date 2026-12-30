# TESTING.md — 測試規範與指南

框架：**Vitest 2**（`globals: true`，不需 import `describe/it/expect/beforeAll`）+ **Supertest**（直接對 Express `app` 發請求，不需啟動 HTTP 伺服器）。

```bash
npm test                      # vitest run，一次性執行全部
npx vitest run tests/cart.test.js   # 只跑單一檔案（注意：該檔若依賴前序資料需自行準備）
```

---

## 1. 重要前提（先讀這個）

1. **測試使用真實的 `database.sqlite`**（專案根目錄），沒有獨立測試 DB、沒有每次測試前清庫。測試產生的使用者 / 訂單 / 購物車資料會**永久留在 DB**，並與開發資料混在一起。
2. 建立訂單會**扣庫存**且不會復原。反覆執行測試會讓 `products[0]` 的庫存持續下降；若降到 0，後續的「加入購物車」會回 400 `STOCK_INSUFFICIENT` 使測試失敗。**遇到莫名的庫存錯誤 → 刪除 `database.sqlite*` 三個檔重建。**
3. `JWT_SECRET` 來自 `.env`（`app.js` 的 `dotenv`）。測試直接 `require('../app')`，**不經過 `server.js`**，所以不會檢查 `JWT_SECRET`、也不會 listen；缺少 `.env` 時註冊 / 登入會 500。
4. Vitest 自動設定 `NODE_ENV=test` → **種子 admin** 使用 bcrypt 1 round；但**註冊 API 一律 10 rounds**，所以每次 `registerUser()` 約花數十~一百多毫秒，這是正常的。
5. 測試依賴種子管理員：`admin@hexschool.com` / `12345678`（若 `.env` 改了 `ADMIN_EMAIL` / `ADMIN_PASSWORD`，**測試內寫死的帳密會失敗**）。

---

## 2. 設定（`vitest.config.js`）

```js
test: {
  globals: true,
  fileParallelism: false,          // 檔案不平行（共用同一個 SQLite 檔）
  sequence: { files: [ ...9 個檔案依序... ] },
  hookTimeout: 10000,              // beforeAll 等 hook 逾時 10 秒
}
```

- **`fileParallelism: false`**：因為所有測試共用單一 DB 檔，必須逐檔執行。
- **`sequence.files`** 明確列出執行順序。**新增測試檔後必須加入此陣列**，否則不保證順序（且需確認不依賴他檔資料）。
- 設定檔本身是 ESM（`import`），測試檔是 CommonJS（`require`）。

---

## 3. 測試檔案表

| 順序 | 檔案 | 案例數 | 涵蓋範圍 | 前置資料來源 |
|------|------|--------|---------|-------------|
| 0a | `test/shipping.test.js` | 18 | 運費模組：宅配 / 超商、1,499 與 1,500、附加費組合、不合法輸入 | 無（純函式） |
| 0b | `test/shippingQuote.test.js` | 13 | 試算端點回傳與參數驗證 | 無 |
| 1 | `tests/auth.test.js` | 6 | 註冊成功、重複 Email 409、登入成功、密碼錯 401、profile 有 / 無 token | 內部自建；使用種子 admin 登入 |
| 2 | `tests/products.test.js` | 4 | 列表、分頁 `page=1&limit=2`、詳情、不存在 404 | 種子商品 |
| 3 | `tests/cart.test.js` | 6 | 訪客：加入 / 取得 / 修改 / 刪除；登入模式加入；不存在商品 404 | `beforeAll` 取 `products[0].id` |
| 4 | `tests/orders.test.js` | 13 | 建單、空購物車 400、未登入 401、列表、詳情、不存在 404；運費與總額、不合法配送選項（結束後還原所用商品庫存） | `beforeAll` 註冊使用者並加購物車 |
| 4b | `tests/ecpay.test.js` | 15 | CheckMacValue 測試向量、checkout 表單簽章、verify（TradeStatus 1/0/10200095、金額不符、驗簽失敗、節流、冪等）、ReturnURL 通知（簽章、金額、RtnCode、冪等）；mock 全域 `fetch`，不連綠界 | 內部自建 |
| 5 | `tests/adminProducts.test.js` | 6 | 列表、新增、更新、刪除（並確認公開 API 404）、一般使用者 403、無 token 401 | `beforeAll` 取 admin token |
| 6 | `tests/adminOrders.test.js` | 4 | 列表、`status=pending` 篩選、詳情（含 `user`）、一般使用者 403 | `beforeAll`：註冊 → 加購物車 → 建單 |

合計 **85** 個案例。各檔的 `beforeAll` 都**自行準備資料**（註冊新使用者、建單），所以**單檔執行是可行的**；但它們仍共用一份 DB 與庫存。

### 3.1 執行順序與依賴關係

- 檔案間**沒有資料傳遞**依賴（無共享變數），依賴的只是：種子商品存在、種子 admin 存在、DB 可寫。
- **檔案內的案例有順序依賴**（上下文變數在 `describe` 內共用）：
  - `auth.test.js`：「註冊」設定 `registeredEmail` / `userToken` → 「重複註冊」「profile」依賴它。
  - `cart.test.js`：「加入」取得 `cartItemId` → 「修改 / 刪除」使用；「刪除」後斷言購物車為空。
  - `orders.test.js`：「建單」取得 `orderId`；「空購物車 400」**依賴上一個案例已清空購物車**；「詳情」依賴 `orderId`。
  - `adminProducts.test.js`：新增 → 更新 → 刪除依序使用同一個 `createdProductId`。
  - 因此**不要用 `it.only` / 調整案例順序 / 平行化案例**，除非先重構成獨立案例。

---

## 4. 輔助函式（`tests/setup.js`）

```js
const { app, request, getAdminToken, registerUser } = require('./setup');
```

| 匯出 | 簽名 | 說明 |
|------|------|------|
| `app` | Express app | `require('../app')`，已含 DB 初始化 |
| `request` | supertest | `request(app).get('/api/...')` |
| `getAdminToken()` | `async () => string` | 以種子帳號 `admin@hexschool.com` / `12345678` 登入，回傳 JWT |
| `registerUser(overrides?)` | `async ({email?, password?, name?}) => { token, user }` | 註冊新使用者。預設 email 為 `test-<timestamp>-<random>@example.com`（唯一）、密碼 `password123`、名稱 `測試使用者` |

`registerUser` 以 `res.body.data.token` 取值——若註冊失敗（如 500），會拋 `TypeError: Cannot read properties of null`，錯誤訊息不直觀，請先檢查 `JWT_SECRET`。

---

## 5. 撰寫新測試的步驟

1. 在 `tests/` 建立 `<領域>.test.js`（命名對應路由檔）。運費模組的測試例外，放在 `test/`（作業規格指定）。
2. 檔頭引入輔助函式：`const { app, request, getAdminToken, registerUser } = require('./setup');`（**使用 `require`，不要 `import`**）。
3. 用 `describe` / `it`（globals 已啟用）。需要共用狀態用 `let` 宣告在 `describe` 內，在 `beforeAll` 或前一個 `it` 設定。
4. 為每個測試**自備資料**（`registerUser()`、透過 API 加購物車、建單），不要假設 DB 為空或特定使用者存在。
5. 把檔名加到 `vitest.config.js` 的 `sequence.files`。
6. 本地連跑兩次 `npm test`，確認可重複執行（不因殘留資料失敗）。
7. 更新本文件的「測試檔案表」與 FEATURES.md 的測試狀態。

### 範例：新增「綠界付款查詢」測試

綠界無法在測試中真的連線，需 mock 全域 `fetch`，並用 `generateCheckMacValue` 產生合法簽章的回應（完整範例見 `tests/ecpay.test.js`）。

```js
const { app, request, registerUser } = require('./setup');
const ecpay = require('../src/services/ecpay');

function mockQuery(tradeStatus, amount) {
  return vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    const body = {
      MerchantID: process.env.ECPAY_MERCHANT_ID,
      MerchantTradeNo: new URLSearchParams(init.body).get('MerchantTradeNo'),
      TradeStatus: tradeStatus,
      TradeAmt: String(amount),
    };
    body.CheckMacValue = ecpay.generateCheckMacValue(
      body, process.env.ECPAY_HASH_KEY, process.env.ECPAY_HASH_IV
    );
    return new Response(new URLSearchParams(body).toString(), { status: 200 });
  });
}

// 建單後：checkout 建立付款嘗試 → verify 查詢
it('should mark order as paid when ECPay reports TradeStatus=1', async () => {
  await request(app).post(`/api/orders/${orderId}/ecpay/checkout`)
    .set('Authorization', `Bearer ${token}`);
  mockQuery('1', totalAmount);

  const res = await request(app).post(`/api/orders/${orderId}/ecpay/verify`)
    .set('Authorization', `Bearer ${token}`);

  expect(res.status).toBe(200);
  expect(res.body.data.state).toBe('paid');
  expect(res.body.data.order.status).toBe('paid');
});
```

> 注意：同一付款嘗試 10 秒內重複 verify 會回 429（節流），所以每個案例請各自建單並 `checkout`。測試後記得 `vi.restoreAllMocks()`。

### 斷言慣例（沿用現有測試）

- 成功：`expect(res.status).toBe(200|201)`、`toHaveProperty('error', null)`、`toHaveProperty('message')`、檢查 `data` 結構。
- 失敗：`toHaveProperty('data', null)`、`expect(res.body.error).not.toBeNull()`（或直接比對 error 代碼）。
- 認證：`.set('Authorization', \`Bearer ${token}\`)`；訪客購物車：`.set('X-Session-Id', sessionId)`。
- 測試用 session id 建議帶 `Date.now()` 避免與舊資料衝突：`'test-session-' + Date.now()`。

---

### 5.1 瀏覽器 E2E（Playwright，skill `ecpay-checkout-e2e`）

與 Vitest 分開，**不在 `npm test` 內**。用真實 Chrome 跑完整結帳：登入 admin → 加入第一個有庫存的商品 → 結帳 → 綠界 **staging** 信用卡付款（測試卡 `4311-9522-2222-2222`、3D 驗證碼 `1234`）→ 回訂單頁確認 `paid`。

```bash
bash .claude/skills/ecpay-checkout-e2e/scripts/run.sh   # 或在 Claude Code 說「跑一次結帳 E2E」
```

- **指令要一字不差**：`.claude/settings.json` 只放行這一條讓 Chrome 在沙盒外啟動；不要加環境變數前綴或 `cd ... &&`。可用 `PORT`、`HEADLESS=1` 調整。
- 腳本若發現沒有 server 會自行啟動（結束時關閉）；若 `:3001` 已有 server 則沿用，**該 DB 會多一張已付款訂單**並扣庫存。
- `.env` 為 `ECPAY_ENV=production` 時直接中止；卡號只會輸入在 `payment-stage.ecpay.com.tw`。
- 需對外連線到綠界 staging；首次執行會把 Playwright 安裝到 `$TMPDIR/ecpay-e2e-deps`。
- **產出**：`e2e-screenshots/<YYYYMMDD-HHMMSS>/`（已列入 `.gitignore`），含逐步截圖、`report.md`、`report.json`。失敗時最後一張截圖即為當下頁面。
- 涵蓋範圍僅桌機版成功路徑；不含手機版、錯誤卡號、付款失敗、註冊。

---

## 6. 覆蓋缺口（已知尚未測試）

| 範圍 | 缺少的案例 |
|------|-----------|
| 認證 | 註冊欄位缺失 / Email 格式 / 密碼過短 400；登入缺欄位；無效 / 過期 token；token 對應使用者已被刪除 |
| 商品 | `limit` 上限 100 夾制、`page` 非法值 |
| 購物車 | 同商品累加、庫存不足 400、`quantity` 非法值、存取他人項目 404、無任何身分 401、無效 JWT 不退回 session |
| 訂單 | 庫存不足、Email 格式錯誤、缺欄位、扣庫存與清購物車的 transaction 結果、存取他人訂單 404 |
| 後台商品 | 驗證失敗（price / stock 型別）、`PUT` 部分更新語意、刪除 pending 訂單商品 409、**刪除在購物車中的商品（目前會 500）** |
| 後台訂單 | 無效 `status` 被忽略、分頁、詳情 404 |
| 其他 | 404（`/api` JSON 與頁面）、`errorHandler`、頁面路由渲染 |

---

## 7. 常見陷阱

| 症狀 | 原因 | 處理 |
|------|------|------|
| `TypeError: Cannot read properties of null (reading 'token')` | 註冊 / 登入回 500：`.env` 缺 `JWT_SECRET` | 建立 `.env`（複製 `.env.example`） |
| 加入購物車 / 建單回 400 `STOCK_INSUFFICIENT` | 反覆測試耗盡 `products[0]` 庫存 | 刪除 `database.sqlite`、`-wal`、`-shm` 重建 |
| 登入 admin 失敗 | `.env` 改過管理員帳密，或舊 DB 內 admin 密碼與現在不同 | 對齊 `.env` 與測試寫死帳密，或重建 DB |
| 綠界付完款仍顯示待付款，toast「查詢綠界付款結果失敗」（502 `PAYMENT_QUERY_FAILED`） | 伺服器由 Claude Code 在 **sandbox 內**啟動，對外 HTTPS（QueryTradeInfo）被擋 | 在自己的終端機執行 `npm start`；回訂單頁按「查詢付款結果」即可補成 `paid` |
| `SQLITE_BUSY` / 資料鎖定 | 另一個程序（如 `npm run dev:server`）同時開著同一個 DB | 測試前關閉開發伺服器 |
| 測試順序錯亂、案例互相影響 | 新檔未登記於 `sequence.files`，或開啟了平行 | 登記檔名；勿改 `fileParallelism` |
| 測試很慢 | 每次 `registerUser` 以 bcrypt 10 rounds 雜湊 | 屬正常；減少不必要的註冊，`hookTimeout` 已設 10 秒 |
| `orders.test` 「空購物車」意外通過 / 失敗 | 它依賴前一案例已建單清空購物車 | 保持案例順序 |
| 測試資料污染開發環境（出現大量 `test-...@example.com`） | 共用同一 DB | 開發前重建 DB，或日後改用獨立測試 DB（需改 `database.js` 支援路徑環境變數） |
| `products[0]` 不是預期商品 | 種子商品同秒建立，`ORDER BY created_at DESC` 同值時順序不保證；後台新增的商品會變成最新 | 測試不要假設特定商品，只使用其 `id` |
| 在測試中遇到 `apiFetch` / `Auth` 找不到 | 它們是瀏覽器全域，非 Node 模組 | 前端腳本不在目前測試範圍 |
