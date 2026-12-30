# 花漾生活 Flower Life — 花卉電商 Demo

一個以 **Express + SQLite** 打造的花卉電商全端範例：RESTful API、伺服器端渲染的頁面殼（EJS）、前端以 Vue 3（CDN）呼叫 API。包含商品瀏覽、訪客 / 會員雙模式購物車、下單（transaction 扣庫存）、配送費用計算（宅配 / 超商取貨 / 偏遠 / 急件）、綠界 ECPay 信用卡付款，以及管理員後台（商品 CRUD、訂單檢視）。

---

## 技術棧

| 層級 | 技術 | 版本（package.json） |
|------|------|------|
| 執行環境 | Node.js（CommonJS） | `engines.node >= 18`；開發環境實測 Node 25.2.1 |
| Web 框架 | Express | `~4.16.1`（安裝 4.16.4） |
| 資料庫 | SQLite via `better-sqlite3`（同步 API，WAL 模式） | `^12.8.0` |
| 認證 | `jsonwebtoken`（HS256，7 天）+ `bcrypt` | `^9.0.2` / `^6.0.0` |
| 模板 | EJS | `^5.0.1` |
| 前端 | Vue 3（unpkg CDN，未鎖版本）、原生 `fetch` | — |
| 樣式 | Tailwind CSS 4（`@tailwindcss/cli`） | `^4.2.2` |
| API 文件 | `swagger-jsdoc`（產生 OpenAPI 3.0.3 `openapi.json`） | `^6.2.8` |
| 其他 | `cors`、`dotenv`、`uuid` | |
| 測試 | Vitest + Supertest | `^2.1.9` / `^7.2.2` |

---

## 快速開始

```bash
# 1. 安裝依賴
npm install

# 2. 建立環境變數（至少需設定 JWT_SECRET）
cp .env.example .env
# 編輯 .env，把 JWT_SECRET 改成你自己的隨機字串

# 3. 建置 CSS 並啟動（http://localhost:3001）
npm start
```

- 首次啟動會自動建立 `database.sqlite`、寫入 **8 筆花卉商品**與**管理員帳號**。
- 前台：<http://localhost:3001/>　後台：<http://localhost:3001/admin/products>
- 預設管理員：`admin@hexschool.com` / `12345678`（可由 `.env` 的 `ADMIN_EMAIL` / `ADMIN_PASSWORD` 修改，僅首次建立 DB 時生效）。

### 開發模式（兩個終端機）

```bash
npm run dev:server   # 終端機 A：後端（無熱重載，改後端需手動重啟）
npm run dev:css      # 終端機 B：Tailwind watch，改樣式自動重建
```

### 執行測試

```bash
npm test
```

測試使用真實的 `database.sqlite`（會產生測試資料並扣庫存），細節與注意事項見 [TESTING.md](./TESTING.md)。

---

## 常用指令

| 指令 | 說明 |
|------|------|
| `npm start` | 建置 CSS（minify）後啟動伺服器 |
| `npm run dev:server` | 只啟動伺服器（`node server.js`） |
| `npm run dev:css` | Tailwind watch |
| `npm run css:build` | 一次性建置 `public/css/output.css` |
| `npm run openapi` | 產生根目錄 `openapi.json` |
| `npm test` | 執行全部測試（`vitest run`） |

### 重置資料庫

```bash
# 先停止伺服器
rm -f database.sqlite database.sqlite-wal database.sqlite-shm
# 重新啟動即會重建並重新種子
```

---

## 專案結構（概覽）

```
server.js / app.js     進入點 / Express 組裝
src/database.js        SQLite 初始化與種子資料
src/utils/             純函式模組（shipping.js 運費規則）
src/middleware/        auth、admin、session、errorHandler
src/routes/            API 路由 + 頁面路由
views/                 EJS（layouts / partials / pages）
public/                靜態資源（Tailwind、Vue 頁面腳本）
tests/                 Vitest + Supertest
docs/                  本文件集
```

詳細目錄見 [ARCHITECTURE.md](./ARCHITECTURE.md)。

---

## 文件索引

| 文件 | 內容 |
|------|------|
| [README.md](./README.md) | 項目介紹、快速開始、技術棧（本文件） |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 目錄結構、啟動流程、API 路由表、回應格式、認證機制、DB schema、金流 / 資料流 |
| [DEVELOPMENT.md](./DEVELOPMENT.md) | 命名規則、模組系統、新增 API / middleware / DB 步驟、環境變數、JSDoc、計畫歸檔流程 |
| [FEATURES.md](./FEATURES.md) | 功能清單、完成狀態、各功能行為與錯誤情境 |
| [TESTING.md](./TESTING.md) | 測試檔案、執行順序、輔助函式、撰寫步驟、常見陷阱 |
| [CHANGELOG.md](./CHANGELOG.md) | 更新日誌 |
| [plans/](./plans/) | 進行中的開發計畫；完成後移至 [plans/archive/](./plans/archive/) |

---


