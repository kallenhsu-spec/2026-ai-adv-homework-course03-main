# ECPay AIO 串接（本地端、主動查詢驗證）

## User Story
身為購物者，我想要用信用卡透過綠界付款，以便真正完成訂單付款；身為開發者，我需要在無法接收綠界 Server Notify 的本地環境，也能確認付款結果。

## Spec
- `POST /api/orders/:id/ecpay/checkout`：建立 payment attempt（新 MerchantTradeNo，EC+英數，≤20），回傳 AIO 表單 `{ action, fields }`，前端以 form POST 導轉綠界（不可 iframe）。僅 `pending` 訂單、本人訂單。
- `POST /api/orders/:id/ecpay/verify`：後端呼叫 `QueryTradeInfo/V5`，驗 CheckMacValue、`MerchantTradeNo`、`TradeAmt == total_amount`；`TradeStatus=1` → 訂單 `paid`；`0` → 維持 pending；`10200095` → 該 attempt `failed`、訂單維持 pending 可重付。同 attempt 10 秒節流（429），避免綠界 403 封鎖 30 分鐘。
- 移除 `PATCH /api/orders/:id/pay` 與前端模擬付款按鈕。
- DB：新增 `payments` 表（`CREATE TABLE IF NOT EXISTS`，不需重建 DB）。
- `ReturnURL` 為綠界必填但本地收不到，計畫當時僅填值、不實作 handler（2026-12-09 已另補 `POST /api/payments/ecpay/return`，見 CHANGELOG）；`ClientBackURL` 導回 `/orders/:id?payment=check`，頁面載入時自動 verify。
- `TotalAmount` = `orders.total_amount`（不含運費）。
- 非目標：OrderResultURL、非信用卡付款、退款、排程補查。

## Tasks
- [x] `payments` 表、`src/services/ecpay.js`
- [x] checkout / verify 端點與 `@openapi`
- [x] 前端訂單頁改為「前往綠界付款」「查詢付款結果」
- [x] `tests/ecpay.test.js`（11 案例，mock fetch）並登記 `vitest.config.js`
- [x] 更新 docs
- [x] 實測：QueryTradeInfo 回應格式、是否需 `EncryptType`
  - 實測結論（2026-12-09，staging 測試商店 3002607，以 `queryTradeInfo()` 查不存在的單號）：回應為 URL-encoded `key=value&...`，`CheckMacValue`（SHA256）驗證通過，查詢**不需** `EncryptType`；查無交易回 `TradeStatus=10200047`（程式視為 pending）；簽章錯誤時 HTTP 500。尚未以真實刷卡的已付款交易驗證 `TradeStatus=1`。
