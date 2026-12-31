# DEVELOPMENT.md — 開發規範

架構背景請先讀 [ARCHITECTURE.md](./ARCHITECTURE.md)；功能行為見 [FEATURES.md](./FEATURES.md)；測試見 [TESTING.md](./TESTING.md)。

---

## 1. 模組系統與技術約束

| 項目 | 規範 |
|------|------|
| 模組系統 | **CommonJS**（`require` / `module.exports`）。後端程式碼**不要**用 `import`/`export`。 |
| 唯一例外 | `vitest.config.js` 使用 ESM（`import { defineConfig } from 'vitest/config'`）——這是 Vitest 設定檔，非應用程式碼。測試檔 `tests/*.test.js` 仍用 `require`。 |
| 前端腳本 | 無打包、無模組；`public/js/*.js` 以 `<script>` 載入，共用全域物件 `Auth`、`apiFetch`、`Notification`、`Vue`。 |
| Express | `~4.16.1`（**4.x**，不是 5；async handler 的 rejected promise 不會自動進 `errorHandler`；`verify` 為 async，必須自行 try/catch） |
| SQLite | `better-sqlite3`（**同步 API**）。寫 handler 時不要 `await` DB 呼叫。 |
| 縮排 / 引號 | 2 空格、單引號、行尾分號（與現有程式碼一致） |
| 語言 | 使用者可見訊息（`message`、UI 文案）為**繁體中文**；程式碼識別字與註解以英文為主，JSDoc `summary` 用繁中 |
| Node 版本 | `package.json` 宣告 `engines.node >= 18`（綠界付款使用全域 `fetch` 與 `AbortSignal.timeout`）；`bcrypt@6`、`better-sqlite3@12` 需有預建 binary 的較新 Node，建議 Node 20+ |

---

## 2. 命名規則對照表

| 對象 | 規則 | 範例 |
|------|------|------|
| 路由檔 | `<領域>Routes.js`（camelCase） | `cartRoutes.js`、`adminProductRoutes.js` |
| 後台路由檔 | `admin<領域>Routes.js` | `adminOrderRoutes.js` |
| Middleware 檔 | `<名稱>Middleware.js`；錯誤處理為 `errorHandler.js` | `authMiddleware.js` |
| 測試檔 | `<領域>.test.js`（與路由檔對應，後台為 `admin<領域>.test.js`） | `adminOrders.test.js` |
| 頁面 EJS | kebab-case，位於 `views/pages/`；後台放 `views/pages/admin/` | `order-detail.ejs` |
| 頁面腳本 | **與 `pageRoutes.js` 的 `pageScript` 值一致**，kebab-case，位於 `public/js/pages/`；後台加 `admin-` 前綴 | `product-detail.js`、`admin-orders.js` |
| API 路徑 | 小寫、複數名詞；後台以 `/api/admin/` 為前綴 | `/api/admin/products` |
| URL 參數 | 單筆 `:id`；購物車項目為 `:itemId` | `/api/cart/:itemId` |
| DB 資料表 | snake_case、複數 | `cart_items`、`order_items` |
| DB 欄位 | snake_case | `password_hash`、`order_no`、`image_url` |
| **請求 body 欄位** | **不一致，須注意**：Auth / 訂單 / 購物車用 camelCase；後台商品用 snake_case | 見下方表 |
| **回應 data 欄位** | DB 欄位原樣輸出（snake_case），購物車內嵌 `product` 物件 | `total_amount`、`order_no` |
| JS 變數 / 函式 | camelCase | `getOwnerCondition`、`generateOrderNo` |
| 常數 | UPPER_SNAKE_CASE | `SAFE_MESSAGES`、`TOKEN_KEY` |
| `error` 代碼 | UPPER_SNAKE_CASE | `VALIDATION_ERROR`、`STOCK_INSUFFICIENT` |
| 訂單編號 | `ORD-YYYYMMDD-XXXXX` | `ORD-20261130-A1B2C` |
| localStorage key | 前綴 `flower_` | `flower_token` |
| Vue 狀態 | `ref` + camelCase；載入旗標 `loading` / `submitting` / `saving` | |

**請求 body 欄位大小寫對照（易錯）**：

| API | 欄位 |
|-----|------|
| `POST /api/auth/register` | `email`, `password`, `name` |
| `POST /api/cart` | `productId`, `quantity`（**camelCase**） |
| `PATCH /api/cart/:itemId` | `quantity` |
| `POST /api/orders` | `recipientName`, `recipientEmail`, `recipientAddress`, `deliveryMethod`, `isRemote`, `isUrgent`（**camelCase**，DB 為 `recipient_name` …） |
| `POST /api/orders/:id/ecpay/checkout`、`/ecpay/verify` | 無 body |
| `POST/PUT /api/admin/products` | `name`, `description`, `price`, `stock`, `image_url`（**snake_case**） |

> 新增 API 時請沿用所屬領域的既有風格，不要混用；若要統一風格，必須走計畫流程並同步前端與測試。

---

## 3. 環境變數

由 `app.js` 第一行 `dotenv` 載入專案根目錄 `.env`。複製 `.env.example` 為 `.env` 後修改。

| 變數 | 用途 | 必要性 | 預設值 | 讀取位置 |
|------|------|--------|--------|---------|
| `JWT_SECRET` | JWT 簽章 / 驗證金鑰 | **必要**（`node server.js` 缺少會 `exit(1)`；測試與其他情境缺少會在簽 token 時 500） | 無 | `server.js`、`authRoutes.js`、`authMiddleware.js`、`cartRoutes.js` |
| `PORT` | HTTP 監聽埠 | 選填 | `3001` | `server.js` |
| `FRONTEND_URL` | CORS 允許的單一 origin | 選填 | `http://localhost:3001`（`.env.example` 範例為 `http://localhost:5173`） | `app.js` |
| `ADMIN_EMAIL` | 種子管理員 Email | 選填 | `admin@hexschool.com` | `database.js` |
| `ADMIN_PASSWORD` | 種子管理員密碼 | 選填 | `12345678` | `database.js` |
| `NODE_ENV` | 為 `test` 時種子 admin 的 bcrypt rounds = 1（加速）；Vitest 會自動設為 `test` | 選填 | 未設定 | `database.js` |
| `DB_PATH` | SQLite 路徑；測試設為 `:memory:` | 選填 | 專案根目錄 `database.sqlite` | `database.js` |
| `ORDER_EXPIRY_MINUTES` | 未付款訂單保留分鐘數 | 選填 | `1440` | `src/services/orderExpiry.js` |
| `BASE_URL` | 服務對外網址，用於綠界 `ClientBackURL` / `ReturnURL` | 選填 | `http://localhost:3001` | `src/services/ecpay.js` |
| `ECPAY_MERCHANT_ID` / `ECPAY_HASH_KEY` / `ECPAY_HASH_IV` / `ECPAY_ENV` | 綠界 AIO 付款（`src/services/ecpay.js`）；`BASE_URL` 組 `ClientBackURL` | 付款功能必要 | `.env.example` 為 staging 測試值 | — |

注意：
- `.env` 被 `.gitignore` 忽略（`.env.*` 也被忽略，但 `!.env.example` 例外）。**不要把正式金鑰寫進 `.env.example`**。
- 種子管理員**只在該 email 不存在時建立**；之後修改 `ADMIN_PASSWORD` 不會更新既有帳號。要重設請刪除 DB 或手動更新。
- 資料庫路徑預設為專案根目錄 `database.sqlite`，可用 `DB_PATH` 覆寫。

---

## 4. 常用指令

| 指令 | 說明 |
|------|------|
| `npm install` | 安裝依賴 |
| `npm start` | `css:build`（Tailwind minify）後 `node server.js` |
| `npm run dev:server` | 僅啟動伺服器（`node server.js`，**無自動重啟**，改後端要手動重啟） |
| `npm run dev:css` | Tailwind watch 模式，改樣式時另開終端機執行 |
| `npm run css:build` | 一次性建置 `public/css/output.css`（minify） |
| `npm run openapi` | 產生專案根目錄 `openapi.json` |
| `npm test` | `vitest run`（一次性，非 watch） |

---

## 5. 新增 API 端點的步驟

以「在既有領域新增端點」為例（新領域見 5.2）。

### 5.1 在既有路由檔新增

1. 確認所屬檔案與認證層級（公開 / JWT / JWT+admin / 雙模式購物車）。後台路由檔已 `router.use(authMiddleware, adminMiddleware)`，新增的端點自動受保護，**不要重複加**。
2. 在檔案內以 `router.<method>(path, handler)` 新增。**路由順序**：靜態路徑（如 `/stats`）必須寫在動態路徑（`/:id`）**之前**，否則會被 `/:id` 吞掉。
3. 驗證順序建議：必填 → 型別/格式 → 資源存在性 → 權限/狀態 → 業務規則 → 寫入。
4. 回應務必使用統一格式 `{ data, error, message }`（成功 `error: null`；失敗 `data: null`）。沿用既有 `error` 代碼，新增代碼要同步更新 ARCHITECTURE.md §4.1。
5. 涉及多表寫入必須使用 `db.transaction(() => {...})`（參考 `orderRoutes.js` 的 `createOrder`）。
6. SQL 一律使用 `?` 參數綁定。**禁止**把使用者輸入拼進 SQL 字串（僅 `cartRoutes.js` 的 `${owner.field}` 例外，其值只來自程式內固定字面值）。
7. 在處理函式上方補上 `@openapi` JSDoc（見 §8）。
8. 在 `tests/` 對應檔新增測試（見 TESTING.md）。
9. 更新 `docs/FEATURES.md`（行為描述）、必要時 `docs/ARCHITECTURE.md`、`docs/CHANGELOG.md`。
10. 若前端要用，新增 / 修改 `public/js/pages/*.js` 並呼叫 `apiFetch`。

### 5.2 新增一個全新的路由領域

1. 建立 `src/routes/<name>Routes.js`：

   ```js
   const express = require('express');
   const db = require('../database');
   const authMiddleware = require('../middleware/authMiddleware');

   const router = express.Router();
   router.use(authMiddleware); // 視需求

   // handlers...

   module.exports = router;
   ```
2. 在 `app.js` 的「API Routes」區塊加 `app.use('/api/<name>', require('./src/routes/<name>Routes'));`，須在 404 handler 之前、且前綴不與既有路由互相包含。
3. `swagger-config.js` 的 `apis: ['./src/routes/*.js']` 會自動納入新檔，不需修改。
4. 新增 `tests/<name>.test.js`（見 TESTING.md）。

---

## 6. 新增 / 修改 Middleware 的步驟

1. 在 `src/middleware/<name>Middleware.js` 建立並 `module.exports = function (req, res, next) {...}`。
2. 失敗時**直接 `res.status().json({ data:null, error, message })` 並 `return`**（不要呼叫 `next(err)`，除非希望走 `errorHandler`——它會把 `error` 固定成 `INTERNAL_ERROR`）。
3. 成功時掛上 `req.<something>` 後呼叫 `next()`。已使用的 request 屬性：`req.user`（`{ userId, email, role }`）、`req.sessionId`。**不要覆寫**。
4. 全域套用 → 在 `app.js` 的「Global middleware」區加入，**注意相對順序**（`express.json()` 必須在需要讀 body 的 middleware 之前）。路由層級套用 → 在 router 上 `router.use(...)` 或放在單一路由參數中。
5. 需要的 middleware 之間有依賴時要明確寫在註解中（如 `adminMiddleware` 依賴 `authMiddleware`）。
6. 補測試並更新 ARCHITECTURE.md 的認證章節。

---

## 7. 修改資料庫的步驟

專案**沒有 migration**。

1. 修改 `src/database.js` 的 `CREATE TABLE IF NOT EXISTS`（新表直接加；既有表欄位異動**不會**套用到既有 DB 檔）。
2. 開發環境：停止伺服器 → 刪除 `database.sqlite`、`database.sqlite-wal`、`database.sqlite-shm` 三個檔 → 重啟（會重建並重新種子）。
   - ⚠️ 這會清空所有開發資料。Vitest 使用記憶體 DB 不受影響，但 E2E 會寫入這個檔案（見 TESTING.md）。
3. 若必須保留資料，在 `database.js` 寫冪等的 `ALTER TABLE`（參考 `addShippingColumns`）並在計畫文件中記錄。
4. 約束（`CHECK` / `FOREIGN KEY`）是最後防線，應用層驗證仍須存在以回傳友善訊息。
5. 注意 `foreign_keys = ON`：新增 FK 時要考慮刪除流程（例如刪除商品前要先清掉引用它的 `cart_items`，否則會因 FK 錯誤回 500）。
6. 更新 ARCHITECTURE.md §6 的 schema 描述。
7. 種子資料只能放在 `seedAdminUser()` / `seedProducts()`，且必須是「不存在才寫入」的冪等寫法。

---

## 8. JSDoc（OpenAPI）格式說明

每個端點上方使用 `@openapi` 區塊，內容為 **YAML**（以 ` * ` 前綴縮排）。由 `swagger-jsdoc` 掃描 `src/routes/*.js`，`npm run openapi` 輸出 `openapi.json`。

規則：
- `tags` 使用：`Auth`、`Products`、`Cart`、`Orders`、`Shipping`、`Admin Products`、`Admin Orders`（新領域自訂新 tag）。
- 認證：JWT 端點 `security: [ - bearerAuth: [] ]`；**購物車**同時列 `bearerAuth` 與 `sessionId` 兩項（`sessionId` 對應 header `X-Session-Id`）；公開端點省略 `security`。
- `summary` 用繁體中文簡述。
- 必須描述 `requestBody`（含 `required` 欄位清單）、`parameters`、各狀態碼 `responses`（至少 200/201 結構與主要錯誤碼）。
- 回應 schema 要反映統一格式（`data` / `error` / `message`）。
- YAML 縮排錯誤會導致 swagger-jsdoc 解析失敗或該端點被略過 → 修改後執行 `npm run openapi` 驗證。

範例（精簡自 `authRoutes.js`）：

```js
/**
 * @openapi
 * /api/auth/register:
 *   post:
 *     summary: 註冊新帳號
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password, name]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 6
 *               name:
 *                 type: string
 *     responses:
 *       201:
 *         description: 註冊成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       400:
 *         description: 參數缺失或格式錯誤
 *       409:
 *         description: Email 已被註冊
 */
router.post('/register', (req, res) => { /* ... */ });
```

購物車端點的 security 區塊：

```yaml
 *     security:
 *       - bearerAuth: []
 *       - sessionId: []
```

函式 / 輔助程式的一般註解以簡短英文 `//` 或 `/** ... */` 說明意圖即可（現有程式如 `tests/setup.js` 的輔助函式使用單行 JSDoc 描述回傳值）。

---

## 9. 新增前端頁面的步驟

1. `views/pages/<page>.ejs`（後台放 `views/pages/admin/`）：根節點 `<div id="app" data-...>`，內容使用 Vue 模板語法。伺服器資料用 `data-*` 屬性傳遞（參考 `product-detail.ejs`）。
2. `public/js/pages/<page>.js`（kebab-case）：`const { createApp, ref, onMounted } = Vue; createApp({ setup() {...} }).mount('#app');`。
3. 需要登入的頁面在 `setup()` 開頭 `if (!Auth.requireAuth()) return {};`（admin layout 已在 layout 內統一做 `requireAdmin`）。
4. 在 `src/routes/pageRoutes.js` 新增路由，呼叫 `renderFront(res, '<page>', { title, pageScript: '<page>' })` 或 `renderAdmin(...)`（後台要傳 `currentPath` 供 sidebar 高亮）。
5. 所有 API 呼叫用 `apiFetch`（自動帶認證 header、處理 401）；錯誤時用 `err.data.message` 顯示後端訊息、成功 / 失敗提示用 `Notification.show(msg, 'success'|'error'|'warning'|'info')`。
6. 新用到的 Tailwind class → 重新建置 CSS（`npm run css:build`）；新色票加在 `public/css/input.css` 的 `@theme`。
7. 後台新頁面要在 `views/partials/admin-sidebar.ejs` 加連結。

---

## 10. 程式碼審查檢查清單

- [ ] 回應格式為 `{ data, error, message }`，HTTP 狀態碼合理（建立 201、驗證 400、未登入 401、無權限 403、不存在 404、衝突 409）
- [ ] 他人資源一律回 404（不要 403），避免洩漏資源存在
- [ ] 多表寫入用 transaction
- [ ] SQL 使用參數綁定
- [ ] 未洩漏 `password_hash` 或內部錯誤細節
- [ ] 有對應測試（`tests/**/*.test.js` 會自動納入，不需登記）
- [ ] 更新 FEATURES / ARCHITECTURE / CHANGELOG；`@openapi` 已同步

---

## 計畫歸檔流程

1. 計畫檔案命名格式：`YYYY-MM-DD-<feature-name>.md`
2. 計畫文件結構：User Story → Spec → Tasks
3. 功能完成後：移至 `docs/plans/archive/`
4. 更新 `docs/FEATURES.md` 和 `docs/CHANGELOG.md`

補充說明：

- 計畫放在 `docs/plans/`（進行中），完成後以移動（非複製）方式歸檔到 `docs/plans/archive/`，檔名不變。
- `<feature-name>` 使用 kebab-case 英文，例如 `2026-12-05-ecpay-integration.md`。
- 計畫模板：

  ```markdown
  # <功能名稱>

  ## User Story
  身為 <角色>，我想要 <目標>，以便 <價值>。

  ## Spec
  - 行為描述 / API 契約（路徑、請求、回應、錯誤碼）
  - 資料庫變更
  - 影響範圍（哪些檔案、前端頁面）
  - 非目標（本次不做）

  ## Tasks
  - [ ] 任務 1
  - [ ] 任務 2（含測試）
  - [ ] 更新 docs/FEATURES.md、docs/CHANGELOG.md
  ```
- 歸檔前確認所有 Tasks 皆已勾選、測試通過（`npm test`）。
