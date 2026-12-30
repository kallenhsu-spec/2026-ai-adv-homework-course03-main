# Shipping 實作計畫

> 執行方式：同一 session 逐項執行（superpowers:executing-plans），不主動 commit。

**Goal:** 運費規則集中在 `src/utils/shipping.js`，建單與前台金額一致。
**Architecture:** 純函式模組；建單與試算端點呼叫它；前台只顯示端點回傳值。
**Tech Stack:** Express 4、better-sqlite3、EJS + Vue 3、Vitest + Supertest。
**Spec:** `docs/plans/archive/2026-12-29-shipping.md`

## Global Constraints
- 宅配 120、超商 60、偏遠 +200、急件 +250、宅配免運門檻 1500（含）。超商不受免運影響。
- CommonJS；回應 `{ data, error, message }`；使用者訊息繁體中文；SQL 用 `?`。
- 不清除既有資料庫。

## Review Focus
- `isRemote: "false"`（字串）：400，不可當成 true。
- 超商 + 偏遠 / 急件建單：400，購物車與庫存不變。
- 未知 `deliveryMethod`：400。
- 既有 `database.sqlite`（無新欄位）：啟動自動補欄位，舊訂單總額不變。
- 前台快速切換選項：舊的試算回應不可蓋掉新的。

## Task 1：模組與單元測試
**Files:** 建 `src/utils/shipping.js`、`tests/shipping.test.js`；改 `vitest.config.js`
**Produces:**
- `calculateShipping({ subtotal, deliveryMethod='home', isRemote=false, isUrgent=false }) → { baseFee, remoteSurcharge, urgentSurcharge, shippingFee }`
- `class ShippingError extends Error`
- `FREE_SHIPPING_THRESHOLD = 1500`

- [x] 寫測試：spec「單元測試預期值」9 案例，加上不合法輸入（未知方式、`isRemote:'false'`、小計 -1 / 1.5、超商+偏遠、超商+急件）皆丟 `ShippingError`
- [x] `npx vitest run tests/shipping.test.js` → FAIL
- [x] 實作 → PASS

## Task 2：資料庫與建單
**Files:** 改 `src/database.js`、`src/routes/orderRoutes.js`、`tests/orders.test.js`
**Consumes:** `calculateShipping`、`ShippingError`
**Produces:** `orders` 欄位 `shipping_fee INTEGER NOT NULL DEFAULT 0`、`delivery_method TEXT NOT NULL DEFAULT 'home'`、`is_remote INTEGER NOT NULL DEFAULT 0`、`is_urgent INTEGER NOT NULL DEFAULT 0`

- [x] 寫整合測試：小額宅配 `total = 小計+120`；偏遠+急件 `+570`；超商 `+60`；滿額超商仍 `+60`；滿額宅配 `+0`；詳情回傳四欄；`cvs+isRemote`、`'drone'`、`isRemote:'false'` → 400 且購物車仍在
- [x] 跑測試 → FAIL
- [x] `database.js` 用 `PRAGMA table_info(orders)` 偵測缺欄後 `ALTER TABLE`；建單整合模組；更新 `@openapi`
- [x] 跑測試 → PASS

## Task 3：試算端點
**Files:** 建 `src/routes/shippingRoutes.js`、`tests/shippingQuote.test.js`；改 `app.js`、`vitest.config.js`
**Produces:** `GET /api/shipping/quote` → `data: { subtotal, baseFee, remoteSurcharge, urgentSurcharge, shippingFee, total, freeShippingThreshold }`

- [x] 寫測試：`subtotal=500` → 120/620；`subtotal=1500&deliveryMethod=cvs` → 60；`isRemote=true` 生效、`isRemote=false` 不加；缺 `subtotal`、`abc`、`-1`、`isRemote=1` → 400
- [x] FAIL → 實作（含 `@openapi`）→ PASS

## Task 4：前台
**Files:** 改 `views/pages/{cart,checkout,order-detail,index}.ejs`、`views/pages/admin/orders.ejs`、`views/partials/footer.ejs`、`public/js/pages/{cart,checkout}.js`

- [x] 依 spec「前台」實作；試算用遞增序號丟棄過期回應；試算未回來前顯示「計算中」
- [x] `npm run css:build`，瀏覽器實測購物車、結帳（宅配/超商/附加費）、訂單詳情、後台

## Task 5：文件與驗證
- [x] 更新 `docs/`（README、ARCHITECTURE、DEVELOPMENT、FEATURES、TESTING、CHANGELOG）與 `CLAUDE.md`
- [x] `npm run openapi`，確認含 `/api/shipping/quote`
- [x] `npm test` 全過；既有 DB 欄位已補上；E2E
