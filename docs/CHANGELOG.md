# CHANGELOG

格式參考 [Keep a Changelog](https://keepachangelog.com/zh-TW/)。版本號依 `package.json`。
每次功能完成（計畫歸檔時）請在 `[Unreleased]` 新增條目，發版時改為版本與日期。

分類：`Added` 新增 ／ `Changed` 變更 ／ `Fixed` 修復 ／ `Removed` 移除 ／ `Security` 安全 ／ `Docs` 文件

---

## [Unreleased]

### Fixed
- 2026-12-30：登入後 `redirect` 只接受站內網址；刪除購物車中的商品不再回 500

### Added
- 2026-12-31：GitHub Actions `.github/workflows/test.yml`，push / PR 時自動執行 `test:unit`、`test:integration` 與全部 Vitest（`npm test`）
- 2026-12-30：訪客購物車併入會員；逾時未付款訂單取消並回補庫存；離島地址自動加收偏遠費；頁面運費文案改由模組帶入
- 2026-12-30：`test:unit` / `test:integration` / `test:e2e`（網路 ATM）/ `postman` 指令；Vitest 改用記憶體資料庫（`DB_PATH`）
- 2026-12-30：綠界付款方式由僅信用卡改為全部（`ChoosePayment=ALL`）
- 2026-12-29：配送費用計算。新增 `src/utils/shipping.js`、`GET /api/shipping/quote`、`POST /api/orders` 的 `deliveryMethod` / `isRemote` / `isUrgent`，`orders` 增加 `shipping_fee` 等四欄（啟動時自動補欄）

- 2026-11-30：綠界 ECPay AIO 信用卡付款（本地端）。新增 `POST /api/orders/:id/ecpay/checkout`、`POST /api/orders/:id/ecpay/verify`（主動呼叫 `QueryTradeInfo/V5` 確認結果，因本地無法接收 Server Notify）、`payments` 表、`src/services/ecpay.js`、`tests/ecpay.test.js`

- 2026-12-09：新增 `POST /api/payments/ecpay/return`（綠界 ReturnURL 通知，不經 JWT，驗 CheckMacValue 與金額後更新付款與訂單，回純文字 `1|OK`）；付款結算抽成 `src/services/paymentSettlement.js`，與 `verify` 共用

- 2026-12-09：前台 8 頁改版為「拱形花店櫥窗」風格，桌機與手機皆對應（設計稿 `design/frontend-design.pen`）。新增 `fl-*` 設計代號、`Noto Serif TC` 900 標題、共用 Header（含手機選單）／Footer、`partials/icon.ejs`；後台維持原 `rose-*` 樣式。首頁商品每頁由 9 筆改為 8 筆（4 欄 × 2 列），移除重複的「精選推薦」區與三張服務卡

- 2026-12-15：綠界結帳瀏覽器 E2E skill `ecpay-checkout-e2e`（Playwright；登入 → 加購物車 → 結帳 → 綠界 staging 付款 → 確認 `paid`），輸出逐步截圖與報告至 `e2e-screenshots/`。商品選取改為取首個「有庫存」卡片（名稱與按鈕同卡），`run.sh` 的 production 檢查提前至沿用 server 之前。用法見 TESTING.md §5.1

### Removed
- 2026-11-30：模擬付款 `PATCH /api/orders/:id/pay` 與前端「付款成功/失敗」按鈕

### Changed
- 2026-12-29：`total_amount` 改為含運費，綠界刷卡金額同步；前台運費由「150 / 滿 500 免運」改為「宅配 120 / 滿 1,500 免、超商 60」
- 付款失敗或中途放棄時訂單維持 `pending`，可重新付款（每次新 MerchantTradeNo）；送綠界金額為 `total_amount`（當時不含運費；2026-12-29 起含運費）

### Docs
- 2026-12-31：修正過時敘述（測試案例數、首頁每頁筆數、登入 redirect、刪除購物車中的商品、測試 DB）
- 2026-11-30：清除文件中殘留的模擬付款描述；`package.json` 宣告 `engines.node >= 18`；修正 `.gitignore` 的 `output.css` 路徑
- 2026-11-30：建立 `CLAUDE.md` 與 `docs/` 文件集（README、ARCHITECTURE、DEVELOPMENT、FEATURES、TESTING、CHANGELOG）及 `docs/plans/`、`docs/plans/archive/` 目錄。內容依原始碼逐檔閱讀撰寫，並記錄以下已知議題（尚未修復，列於此供後續排程）：
  - 刪除仍在購物車中的商品會因 FK 約束回 500（應回 409 或連帶清除）
  - 訪客購物車登入後不合併
  - 運費僅前端計算，`orders.total_amount` 不含運費（2026-12-29 已解決）
  - `PUT /api/admin/products/:id` 的 `name` 傳非字串會 500
  - 失敗付款不回補庫存且不可重試
  - `PATCH /api/orders/:id/pay` 由使用者自行決定付款結果（Demo 模擬）
  - ECPay 與 `BASE_URL` 環境變數已預留但未被程式使用
  - 登入頁密碼錯誤時，`apiFetch` 的 401 全域處理會重新導向 `/login`，錯誤提示可能不明顯

---

## [1.0.0] — 初始版本

> 專案無 git 歷史，日期未記錄；檔案修改時間約為 2026-04-07。以下為現有程式碼所涵蓋的功能。

### Added
- **認證**：`POST /api/auth/register`、`POST /api/auth/login`、`GET /api/auth/profile`（JWT HS256、7 天；bcrypt）
- **商品**：公開列表（分頁，`limit` 上限 100）、詳情；8 筆花卉種子商品
- **購物車**：雙模式認證（JWT / `X-Session-Id`）的新增（同商品累加）、查詢、修改數量、刪除，含庫存檢查
- **訂單**：由購物車建立訂單（transaction：建單、訂單明細快照、扣庫存、清購物車）、我的訂單列表 / 詳情、模擬付款 `PATCH /api/orders/:id/pay`
- **後台**：商品列表 / 新增 / 更新（部分更新語意）/ 刪除（有 pending 訂單時 409）；訂單列表（`status` 篩選）/ 詳情（含使用者資訊）
- **資料庫**：SQLite（WAL、`foreign_keys=ON`），5 張表：`users`、`products`、`cart_items`、`orders`、`order_items`；種子管理員與商品
- **前端**：EJS + Vue 3 頁面——首頁、商品詳情、購物車、結帳、登入 / 註冊、我的訂單、訂單詳情、404、後台商品管理、後台訂單管理；Tailwind CSS 4 玫瑰色系主題
- **統一回應格式** `{ data, error, message }` 與全域 `errorHandler`（不洩漏內部錯誤）
- **OpenAPI**：各路由 `@openapi` JSDoc 與 `npm run openapi` 產生 `openapi.json`
- **測試**：Vitest + Supertest，6 個測試檔共 32 個案例
- **開發環境**：`.claude/settings.json`（sandbox 與權限設定）
