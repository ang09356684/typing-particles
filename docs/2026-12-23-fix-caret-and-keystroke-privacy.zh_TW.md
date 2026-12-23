# 修正紀錄：打字被打斷、按鍵外洩、切換特效卡死、Retina 粒子錯位

- 日期：2026-12-23
- 版本基準：1.0.1（`7f3fe02`）
- 發布版本：1.0.2（2026-12-23 送審），包含本文件列出的所有修正
- Branch：`fix/caret-input-and-keystroke-privacy`
- 修改檔案：`content/caret-detector.js`、`content/content.js`、`content/particle-engine.js`、`content/canvas-manager.js`

## 摘要

| # | 問題 | 使用者看到的現象 | 修法 |
|---|---|---|---|
| 1 | contenteditable 裡的 `<input>` / `<textarea>` 走錯偵測路徑 | 輸入 `hello`，欄位只有 `h` | 先判斷 `tagName`，再判斷 `isContentEditable` |
| 2 | 偵測游標時改動網頁的 DOM 與 selection | Shadow DOM 編輯器裡文字遺失或順序錯亂 | 改成只讀取、不寫入 |
| 3 | iframe 的按鍵用 `postMessage(..., '*')` 傳給最上層網頁 | 外層網頁讀得到密碼，關閉特效也一樣 | 移除轉送，改為直接監聽 Google Docs 的 iframe |
| 4 | 量位置用的隱藏元素把輸入內容放進網頁 DOM | 網頁自己的程式看得到明文 | 放進 closed shadow root |
| 5 | 動畫播放中切換特效 | 畫面殘留粒子，繼續打字也不恢復 | 每顆粒子記住產生它的特效 |
| 6 | Retina 螢幕上，網頁載入後沒有套用縮放 | 粒子出現在左上方，座標只有正確值的一半 | 先取得 canvas context，再計算尺寸 |

## 原因與修法

### 1. input 走錯偵測路徑

`<input>` 放在 contenteditable 容器裡，或自己帶有該屬性時，`isContentEditable` 也是 `true`。原本先判斷它，input 就被送進只適用於 contenteditable 的路徑。input 的游標存在元素內部（`selectionStart`），document 的 selection 只給得出 input 外面的位置。

`detect()` 現在先處理 `INPUT` / `TEXTAREA`。

### 2. 偵測游標時改動網頁

原本的 Method 4 會插入一個 `<span>` 量位置，移除後再用 `removeAllRanges()` 加 `addRange()` 還原 selection。問題 1 的 input 和 Shadow DOM 裡的編輯器，存下來的位置本來就不是真正的游標，「還原」等於把游標移走。

- 移除 Method 4，不再寫入 DOM 或 selection。
- 用 `el.getRootNode().getSelection()` 讀取 Shadow DOM 內真正的游標，並確認它在該元素裡。
- 新增 `_caretFromNeighbours()`：Chrome 量不到游標時（空白行、圖片或 @mention 旁邊），改量旁邊現有的內容。

### 3. 按鍵外洩

原本每個 iframe 都會把按鍵送給 `window.top`，但只有 Google Docs 的 echo、diffuse 特效用得到。這段程式沒有排除密碼欄，也沒有檢查特效是否啟用；接收端也不檢查來源。

現在由 Google Docs 的最上層頁面直接監聽同源的打字 iframe，不發送任何訊息。附帶效果：

- `about:blank` 的 iframe 也收得到字元（原本收不到，因為 extension 不會注入這種 iframe）。
- 使用輸入法時取得組好的字，不再把注音或拼音的原始按鍵當成字元。

Docs 的輸入元素使用 `EditContext`：數字和英文有 `keydown` 可用，但中文的選字完成事件（`compositionend`）只發給 `EditContext` 物件，不會發給 DOM。所以除了 DOM，也要監聽輸入元素的 `editContext`。

Docs 在選字過程中就會顯示文字，按下確認時游標可能不再移動。原本只有游標移動才會觸發特效，所以選字完成時改為直接觸發；游標稍後才移動時也只觸發一次。

### 4. 輸入內容出現在網頁 DOM

量 input 游標位置用的 mirror 元素原本直接放在 `<body>`，內容就是使用者輸入的文字。

- 改放在 closed shadow root 裡，網頁讀不到。
- 外層容器的樣式都加上 `!important`，避免網頁的 `body > div { min-height: 100vh }` 這類規則讓它蓋住頁面。
- `<body>` 本身可編輯時改掛在 `<html>` 下，避免混進使用者正在編輯的內容。

### 5. 切換特效後畫面卡死

新特效拿到舊粒子時，缺少自己需要的欄位，算出 `NaN`，`createRadialGradient()` 丟出例外，動畫迴圈就停了。切到 firefly、bubble、diffuse 時會發生。

粒子現在記住自己的 `effect`，會用原本的特效播完；新打的字用新特效。

### 6. Retina 螢幕上粒子錯位

`CanvasManager.init()` 先呼叫 `_resizeCanvas()`，之後才取得 `_ctx`，所以第一次的 `setTransform(dpr, …)` 沒有執行。螢幕縮放為 2 倍時，粒子的座標和大小都只有一半，直到視窗大小改變才恢復正常。

這是在真實的 Google Docs 上測試時發現的既有問題。先前的測試用 1 倍縮放，而且只檢查計算出的座標，所以沒抓到；現在加上檢查實際畫出的像素位置。

## 驗證

在 Chrome 159 headless 載入真正的 extension，頁面全由本機提供。同一套測試分別跑原始版與修正版（2 倍縮放）：

| 測試 | 原始版 | 修正版 |
|---|---|---|
| 回歸測試 | 75 項通過、63 項失敗 | 141 項全過 |
| 游標位置情境（23 個） | 2 個偏差、1 個無法量測 | 2 個偏差，與原始版相同 |

涵蓋：一般與巢狀 input、textarea、Shadow DOM（含巢狀）、空白行、置中與 RTL、圖片與 @mention、中文輸入法、CSS `zoom` / `scale`、密碼欄、跨網域 iframe、144 種特效切換組合。

另外確認過測試本身有效：把 shadow root 改成 `open` 並拿掉 `!important` 後，測試會失敗。

### 在真實 Chrome 上的測試

- 舊版：在跨 frame 測試頁的密碼欄輸入假文字，外層網頁全部收到，關閉特效時也一樣。新版收到 0 個字。
- contenteditable 裡的 input：完整收到輸入的文字，游標沒有跑掉。
- Google Docs：打字的 iframe 確定是 `about:blank`，所以舊版的字元轉送在 Docs 從未生效。粒子會隨每次按鍵觸發，套用正確縮放後會出現在游標旁。英文的「文字迴響」正常，光圈疊在剛打的字上。
- Google Docs 的注音輸入：使用者實測，選字確認後「文字迴響」正常出現。

### 獨立 review

由兩個獨立 agent 分別討論修法與 review 程式碼。

第一輪 review 提出三項，都已重現並處理：

| 等級 | 問題 | 處理 |
|---|---|---|
| Must fix | mirror 的外層容器在某些網頁樣式下會蓋住整頁 | 已修（見第 4 點） |
| Should fix | 測試看不到 shadow root 內部，守不住隱私要求 | 已補測試 |
| Nit | 大圖旁的粒子偏高 45px | 已修，誤差在 4px 內 |

第二輪 review 涵蓋上述修改、Retina 縮放和 Google Docs 的輸入處理，結論是沒有必修問題，前三項確認關閉。另外提出兩項：

| 等級 | 問題 | 處理 |
|---|---|---|
| Should fix | 游標在多行段落前時，粒子落在最後一行（大圖規則套用範圍太寬） | 已修並補測試；修改後沒有再送 review |
| Nit | Google Docs 選字確認後 80 毫秒內接著打下一個字，光圈可能偏一格 | 不修，影響很小 |

## 尚未驗證

- **Google Docs 的「擴散漸層」**：還沒在真實 Docs 上看過。它和「文字迴響」用同一個字元來源。
- 真正的 ProseMirror、Lexical、Quill 編輯器，以及 Windows 版 Chrome：只模擬過對應的 DOM 或行為。

## 後續修正

以下是當時列為「已知但沒處理」的項目，以及之後才發現的問題，都已在 1.0.2 修正：

| 問題 | 修法 |
|---|---|
| 動畫以影格計算，120Hz 螢幕上快一倍 | 固定每步 1/120 秒，速度與更新率無關 |
| input、textarea 的粒子位置偏移 | mirror 改用 padding box 寬度並扣除捲軸，保留連續空白，處理垂直置中、縮放，並等瀏覽器捲動完再測量 |
| 低強度時部分特效沒有粒子 | 每次至少產生一顆；原本有粒子的畫面不變 |
| 深色頁面被當成淺色 | 用 1×1 canvas 換算任何 CSS 顏色，往上找到 `<html>` 和 shadow root 外，並計入半透明圖層；讀不到背景時依文字顏色推測 |
| checkbox、radio、range 等觸發粒子 | 只接受文字類 input |
| `<dialog>`、popover、全螢幕內看不到粒子 | canvas 設為 `popover="manual"`，每次產生粒子時重新置頂 |
| canvas 被頁面移除後失效 | 產生粒子時檢查並加回 |
| emoji 顯示亂碼 | 以 `Intl.Segmenter` 取最後一個完整字元 |
| 拖曳強度滑桿超過寫入配額 | 最多每 600 毫秒寫入一次，popup 失去焦點或隱藏時補寫 |
| 儲存的設定被清空後，沒有恢復成預設值 | 讀到空值時改用 `DEFAULT_SETTINGS`，預設值只在 `shared/constants.js` 定義一次 |
| Google Docs 追蹤到別人的游標、游標重建後失效 | 只認 `#kix-current-user-cursor-caret`，被重建時重新尋找 |
| 選字確認後立刻打字，光圈偏一格 | 下一個按鍵或組字開始前，先畫出上一個字 |
| Google Docs 剛開啟、還沒打字就噴粒子 | 按過第一個鍵之後才開始反應 |
| 測量用的容器影響 `body > :last-child` 樣式 | 改放在 `<html>` 下，不再放進 `<body>` |
| `<html>` 設定 `zoom` 時粒子畫錯位置 | 在 canvas 上抵銷縮放 |
| `docs/implementation.md` 內容過時 | 已更新 |

值得記住的兩件事：

- 真正的工具列 popup 關閉時，在 `pagehide` 裡寫入 `chrome.storage` 會遺失（6 次都沒成功）；在 `blur` 和 `visibilitychange` 寫入則 48 次都成功。把 popup 當成分頁開來測，看不出這個差別。
- popover 屬性要放在 shadow root 內的 canvas 上。放在外層的話，頁面若有 `::backdrop { backdrop-filter: … }`，打字時整頁會變模糊。

## 已知限制

- `type="search"`、`type="number"` 且文字靠右時，粒子會偏右約 15 到 25px（瀏覽器內建按鈕占的寬度）。
- 左右書寫方向混排時，粒子可能偏 4 到 12px。
- 一次確認多個字時，「文字迴響」只顯示最後一個字。
- 頁面在 `input` 事件中移除輸入框時，最後一個字沒有粒子。
- 開啟 Google Docs 後，若第一次輸入沒有按鍵事件，那一次可能沒有粒子；按過任何鍵後恢復正常。
- 頁面呼叫 `document.open()` 後，需要重新整理才會有特效。
- Google Docs 多人共編與游標重建只在模擬頁面測過。
