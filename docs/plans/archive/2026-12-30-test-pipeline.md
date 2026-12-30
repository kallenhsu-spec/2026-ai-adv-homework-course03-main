# 完整測試流程

## User Story
身為開發者，我想要一組指令驗證 API、資料庫、庫存、前端操作與綠界付款，以便改動後能確認沒壞。

## Spec
- Integration：Vitest + Supertest，記憶體 SQLite（`DB_PATH`），不動 `database.sqlite`
- E2E：Playwright 打已啟動的 :3001，網路 ATM（台灣土地銀行）付款到 `paid`
- Postman：由 `openapi.json` 轉換，含 `baseUrl` / `token` / `sessionId`
- 綠界 `ChoosePayment` 改為 `ALL`

## Tasks
- [x] `DB_PATH` 與 Integration Test
- [x] Playwright E2E 與付款截圖
- [x] Postman 產生器
- [x] package.json 指令與文件
