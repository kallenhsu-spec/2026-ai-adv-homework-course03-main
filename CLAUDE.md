# CLAUDE.md

## 專案概述
花漾生活 Flower Life（`backend-project`）— Express 4 + better-sqlite3（SQLite）+ EJS + Vue 3（CDN）+ Tailwind CSS 4 的花卉電商 Demo；JWT 認證、訪客/會員雙模式購物車、綠界 ECPay 信用卡付款（本地端以 QueryTradeInfo 主動查詢驗證）、管理員後台；測試為 Vitest + Supertest。CommonJS。

## 常用指令
```bash
npm install            # 安裝依賴
cp .env.example .env   # 首次：務必設定 JWT_SECRET
npm start              # css:build 後啟動（http://localhost:3001）
npm run dev:server     # 只啟動後端（無熱重載）
npm run dev:css        # Tailwind watch（改樣式時）
npm run css:build      # 建置 public/css/output.css
npm run openapi        # 產生 openapi.json
npm test               # vitest run（記憶體 DB，不動 database.sqlite）
npm run test:unit      # 運費單元測試
npm run test:integration
npm run test:e2e       # Playwright；:3001 沒開會自動啟動，會寫入開發 DB
npm run postman        # openapi.json → postman/collection.json
```
重置資料庫：停止伺服器後 `rm -f database.sqlite database.sqlite-wal database.sqlite-shm`。

## 關鍵規則
- **回應格式固定為 `{ data, error, message }`**（成功 `error:null`、失敗 `data:null`）；使用者可見訊息用繁體中文；SQL 一律用 `?` 參數綁定。
- **認證層級**：`/api/orders`、`/api/auth/profile` 用 `authMiddleware`；`/api/admin/*` 用 `authMiddleware` + `adminMiddleware`；`/api/cart` 用自有 `dualAuth`（JWT 或 `X-Session-Id`，帶了無效 JWT 會直接 401 不退回 session）。他人資源回 404 而非 403。
- **JWT 內含 `role`、不重查 DB**；`better-sqlite3` 為同步 API（不要 `await`）；多表寫入必須用 `db.transaction`（參考 `orderRoutes.js` 建單）。
- **金額為整數 TWD、`orders.total_amount` = 商品小計 + `shipping_fee`**；運費規則只寫在 `src/utils/shipping.js`（宅配 120、滿 1500 免；超商固定 60；偏遠 +200、急件 +250 僅宅配；離島地址自動視為偏遠），前台透過 `GET /api/shipping/quote` 取得金額，不要另寫常數。付款走綠界 AIO：`POST /api/orders/:id/ecpay/checkout` 建表單、`POST /api/orders/:id/ecpay/verify` 主動查詢（本地收不到 Server Notify，ReturnURL 僅填值不依賴）；`ECPAY_*`、`BASE_URL` 已使用，送綠界金額含運費。
- **DB 沒有 migration 框架**：改既有表需在 `database.js` 寫冪等的 `ALTER TABLE`（參考 `addShippingColumns`）或重建 `database.sqlite*`。Vitest 以 `DB_PATH=:memory:` 執行，與開發 DB 隔離。
- 修改 Tailwind class 後要重建 CSS；新增/修改端點要同步 `@openapi` JSDoc、測試與 docs。
- 功能開發使用 `docs/plans/` 記錄計畫（`YYYY-MM-DD-<feature-name>.md`，結構 User Story → Spec → Tasks）；完成後移至 `docs/plans/archive/`，並更新 `docs/FEATURES.md` 和 `docs/CHANGELOG.md`。

## 詳細文件
- ./docs/README.md — 項目介紹與快速開始
- ./docs/ARCHITECTURE.md — 架構、目錄結構、資料流
- ./docs/DEVELOPMENT.md — 開發規範、命名規則
- ./docs/FEATURES.md — 功能列表與完成狀態
- ./docs/TESTING.md — 測試規範與指南
- ./docs/CHANGELOG.md — 更新日誌

@docs/README.md
@docs/ARCHITECTURE.md
@docs/DEVELOPMENT.md
@docs/FEATURES.md
@docs/TESTING.md
@docs/CHANGELOG.md
