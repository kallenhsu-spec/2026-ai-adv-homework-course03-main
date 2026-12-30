---
name: ecpay-checkout-e2e
description: 用 Playwright 對本專案（花漾生活）跑完整結帳 E2E：登入 admin → 加入購物車 → 結帳 → 綠界 staging 信用卡付款（測試卡）→ 回到訂單頁確認已付款，並在結束後產出逐步截圖與報告。只要使用者提到 E2E、端對端測試、跑一次結帳流程、測試綠界／ECPay 付款、金流測試、驗證下單到付款整條路、改完前台或付款相關程式想確認沒壞，即使沒說 Playwright 也要使用此 skill。
---

# ECPay 結帳 E2E

一條指令跑完「登入 → 加購物車 → 結帳 → 綠界信用卡付款 → 訂單已付款」，每一步都截圖，最後給報告。

## 執行

```bash
bash .claude/skills/ecpay-checkout-e2e/scripts/run.sh
```

預設會開啟可見的 Chrome 視窗。可選環境變數（`PORT`、`HEADLESS=1`、`ADMIN_EMAIL` / `ADMIN_PASSWORD`、`E2E_DEPS_DIR`）只在**沒有沙盒排除規則的環境**或你自己的終端機使用；在本專案的 Claude session 裡，加前綴會讓指令不符合排除規則，所以直接用預設值執行。

腳本會自己處理：
1. 使用專案 devDependencies 的 `playwright`（先 `npm install`）；瀏覽器用本機 Google Chrome。
2. 若 `PORT` 已有 server 就沿用；否則複製 `.env.example` → `.env`、啟動 `node server.js`（`BASE_URL` 與 `PORT` 同步），結束後關閉並刪掉它建立的 `.env` / `database.sqlite*`。
3. 跑 `scripts/checkout.e2e.js`，截圖與報告寫到 `e2e-screenshots/<時間戳>/`（已加入 `.gitignore`）。

## 測試完成後必做：附上截圖

執行結束後，必須把結果回報給使用者並附截圖：
1. 讀 `e2e-screenshots/<時間戳>/report.md`（步驟表：PASS/FAIL、耗時、備註）。
2. 用 Read 開啟關鍵截圖給使用者看：至少「Choose credit card…」（綠界填卡）與最後的「Order shows as paid」；失敗時開啟失敗那一步的截圖。
3. 回覆裡列出截圖資料夾的**完整絕對路徑**與每步結果。失敗就如實說明卡在哪一步，不要美化。

## 流程與為什麼這樣寫

| 步驟 | 重點 |
|---|---|
| 登入 | `#login-email` / `#login-password`，預設 admin@hexschool.com / 12345678 |
| 加入購物車 | 首頁第一個「有庫存」的 `article`（含「加入購物車」按鈕者；售完會顯示「已售完」），商品名與按鈕取自同一張卡片；等「已加入購物車」提示 |
| 結帳 | `#recipient-name` / `#recipient-email` / `#recipient-address` → 「確認送出訂單」，進訂單頁（待付款） |
| 前往綠界 | 按「前往綠界付款」，會導到 `payment-stage.ecpay.com.tw`；腳本只在此網域輸入卡號，防止誤填到正式站 |
| 填信用卡 | 必須用 `pressSequentially` 逐字輸入。綠界靠鍵盤事件組卡號，`fill()` 會讓頁面回「請輸入信用卡卡號」 |
| 立即付款 | 會依序跳出兩種彈窗：「測試環境」提示（按「關閉」後要再點一次「立即付款」）與金額確認（按「確定」）。腳本用迴圈處理，順序不固定也能過 |
| 3D 驗證 | 綠界模擬發卡行頁面：按「取得OTP服務密碼」→ 頁面直接印出「OTP密碼：1234」→ 讀出並填入 → 「送出」→ 綠界顯示「付款成功」 |
| 回商店 | 綠界成功頁不會立刻自動跳轉，要按「返回商店」才導回 `/orders/:id?payment=check`；頁面自動呼叫 verify（本機收不到 ReturnURL，所以靠主動查詢） |
| 驗證 | 畫面出現「付款成功」「已付款」，且 `/api/orders/:id` 的 `status === 'paid'` |

測試卡（綠界公開 staging 卡）：`4311-9522-2222-2222`、12/30、CVV `222`。不要換成真實卡號。

## 前置條件與限制

- 需要網路連到 `payment-stage.ecpay.com.tw`。本專案 `.claude/settings.json` 的沙盒 `allowedDomains` 已加入此網域；若在別的環境被擋，需放行它。
- Chrome 在沙盒內會因 crashpad／socket 目錄寫入被擋而無法啟動，所以 `.claude/settings.json` 的 `sandbox.excludedCommands` 已放行 `bash .claude/skills/ecpay-checkout-e2e/scripts/run.sh`（只放行這一條）。請**一字不差**用這個指令執行，不要加環境變數前綴或用 `cd ... &&` 串接，否則可能不符合排除規則而被沙盒擋下（比對方式我沒有驗證，這是保守寫法）。若 Chrome 啟動失敗，`report.md` 會寫明原因。
- 專案根目錄 `.env` 若是 `ECPAY_ENV=production`，腳本會直接中止（沿用已在跑的 server 時也會檢查 `.env`，但無法得知該 server 實際載入的設定，仍以「只在 `payment-stage.ecpay.com.tw` 輸入卡號」的網域檢查兜底）。
- 若使用者本機已有 server 在跑，測試會在它的資料庫多一張已付款訂單。
- 綠界頁面改版時，選擇器（`#CCpart1`…、「立即付款」）可能失效；失敗截圖會顯示當下頁面，據此更新 `scripts/checkout.e2e.js`。
- 此 skill 不涵蓋：手機版、錯誤卡號、付款失敗分支、註冊流程。
