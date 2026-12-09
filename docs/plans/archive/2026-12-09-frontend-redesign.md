# 前台頁面改版（拱形花店櫥窗）

## User Story
身為購物者，我想要在桌機與手機上都看到一致、好讀、有花店辨識度的前台頁面，以便更順利完成選購與付款；身為開發者，我需要把設計稿（`design/frontend-design.pen`）落實為可維護的 EJS + Tailwind 頁面，且不影響後台。

## Spec
- 範圍：前台 8 頁（首頁、商品詳情、購物車、結帳、登入／註冊、我的訂單、訂單詳情、404）＋共用 Header／Footer，桌機（≥768px）與手機皆需對應。
- 設計代號以 `fl-*` 前綴新增到 `public/css/input.css` 的 `@theme`（`fl-mist`、`fl-ink`、`fl-peony`、`fl-leaf`、`fl-blush`、`fl-muted`、`fl-line`），**不修改**既有 `rose-*` 等代號，後台維持原樣。
- 字型：標題 `Noto Serif TC` 900（`font-display`），內文 `Noto Sans TC`。
- 記憶點：拱形圖框（`rounded-t-full`）；商品不裝卡片，偶數欄錯位。
- 不改 API、不改 Vue 狀態與函式名稱；僅調整模板與 class。`#cart-badge`、`#auth-nav`、`#orders-link` 三個 id 維持不變。
- 首頁商品每頁由 9 筆改為 8 筆（4 欄 × 2 列）。
- 刻意移除：首頁「精選推薦」（與全部商品重複）、三張服務卡（併入品牌故事）。
- 非目標：後台頁面、註冊分頁的獨立設計稿、空狀態插圖、深色模式。

## Tasks
- [x] 設計代號、字型、共用元件 class（`page-x`、`btn-*`、`field-input`）
- [x] 共用 Header（含手機選單）／Footer／icon partial／front layout
- [x] 首頁、商品詳情
- [x] 購物車、結帳
- [x] 登入／註冊、我的訂單、訂單詳情、404
- [x] 以瀏覽器逐頁檢查桌機與手機；`npm test` 全數通過
- [x] 更新 docs（ARCHITECTURE 目錄、DEVELOPMENT 設計代號、CHANGELOG）

## 驗證紀錄
- 以 headless Chrome 逐頁截圖（桌機 1440、手機 390）：首頁、商品詳情、購物車、結帳、登入、訂單、訂單詳情、404，皆與設計稿一致、無版面溢出。
- `npm test` 47/47 通過；後台 `/admin/products` 回 200。
- 未驗證：手機漢堡選單的互動展開、結帳錯誤狀態的實際畫面、註冊分頁。
