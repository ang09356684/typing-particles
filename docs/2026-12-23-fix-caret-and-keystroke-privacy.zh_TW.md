# TypeSpark 1.0.2 修正紀錄（共 23 項）

- 日期：2026-12-23（同日送審）
- 修改前的版本：1.0.1（`7f3fe02`）
- 相關 commit：`e45f083`、`cc99fe6`、`17e7f39`
- 修改範圍：`content/`、`popup/`、`shared/`

## 修正總覽

### 會影響打字或隱私

| # | 原本的問題 | 修法 |
|---|---|---|
| 1 | 可編輯區塊裡的 `<input>` / `<textarea>` 會掉字，輸入 `hello` 只剩 `h` | 先判斷 `tagName`，再判斷 `isContentEditable` |
| 2 | Shadow DOM 編輯器裡文字遺失或順序錯亂 | 偵測游標時只讀取，不改動網頁的 DOM 與 selection |
| 3 | iframe 裡打的字（包含密碼）會被外層網頁讀到，關閉特效也一樣 | 移除 `postMessage` 轉送，改為直接監聽 Google Docs 的 iframe |
| 4 | 輸入內容出現在網頁 DOM，網站的程式讀得到 | 測量用的 mirror 放進 closed shadow root |

### 特效失效或看不到

| # | 原本的問題 | 修法 |
|---|---|---|
| 5 | 播放中切換特效，畫面卡住不再動 | 每顆粒子記住產生它的特效 |
| 6 | `<dialog>`、popover、全螢幕內看不到粒子 | canvas 設為 `popover="manual"`，每次產生粒子時重新置頂 |
| 7 | canvas 被網頁移除後，特效不再出現 | 產生粒子時檢查並加回 |
| 8 | 低強度時部分特效沒有粒子 | 每次至少產生一顆；原本有粒子的畫面不變 |

### 位置不準

| # | 原本的問題 | 修法 |
|---|---|---|
| 9 | Retina 螢幕上，粒子出現在左上方，座標只有正確值的一半 | 先取得 canvas context，再計算尺寸 |
| 10 | 有內距、邊框、連續空白或捲動的 input、textarea，粒子偏掉 | mirror 改用 padding box 寬度並扣除捲軸，保留連續空白，處理垂直置中，並等瀏覽器捲動完再測量 |
| 11 | 網頁使用 `zoom` 或 `scale` 時，粒子畫錯位置 | 測量時換算縮放；`<html>` 的 `zoom` 在 canvas 上抵銷 |

### 顏色、速度與顯示

| # | 原本的問題 | 修法 |
|---|---|---|
| 12 | 部分深色網頁被當成淺色，粒子看不清楚 | 用 1×1 canvas 換算任何 CSS 顏色，往上找到 `<html>` 和 shadow root 外，並計入半透明圖層；讀不到背景時依文字顏色推測 |
| 13 | 動畫以影格計算，120Hz 螢幕比 60Hz 快一倍 | 固定每步 1/120 秒，所有螢幕都是原本 120Hz 的速度 |
| 14 | emoji 在「文字迴響」和「擴散漸層」裡變亂碼 | 以 `Intl.Segmenter` 取最後一個完整字元 |
| 15 | checkbox、radio、range、`<select>` 等操作也會觸發粒子 | 只接受文字類 input |
| 16 | 測量用的容器成為 `<body>` 的最後一個元素，影響 `body > :last-child` 樣式 | 改放在 `<html>` 下 |

### Google Docs

| # | 原本的問題 | 修法 |
|---|---|---|
| 17 | 「文字迴響」和「擴散漸層」拿不到輸入的字，中文選字後沒有特效 | 監聽打字 iframe 的按鍵和 `EditContext` 的選字完成事件（見第 3 項的說明） |
| 18 | 多人編輯時，可能跟到別人的游標 | 只認 `#kix-current-user-cursor-caret` |
| 19 | Docs 重建游標後，特效失效 | 偵測到游標被移除時重新尋找 |
| 20 | 選字確認後立刻打字，特效偏一格 | 下一個按鍵或組字開始前，先畫出上一個字 |
| 21 | 剛打開文件、還沒打字就噴粒子 | 按過第一個鍵之後才開始反應 |

### 設定

| # | 原本的問題 | 修法 |
|---|---|---|
| 22 | 快速拖曳強度滑桿，超過 `chrome.storage.sync` 的寫入配額 | 最多每 600 毫秒寫入一次，popup 失去焦點或隱藏時補寫 |
| 23 | 儲存的設定被清空後，沒有恢復成預設值 | 讀到空值時改用 `DEFAULT_SETTINGS`，預設值只在 `shared/constants.js` 定義一次 |

README 和 `docs/implementation.md` 也一併更新到符合現在的做法。

## 主要問題的原因與修法

以下是影響最大、原因較複雜的項目，編號與上表相同。其餘項目的修法見上表。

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

### 9. Retina 螢幕上粒子錯位

`CanvasManager.init()` 先呼叫 `_resizeCanvas()`，之後才取得 `_ctx`，所以第一次的 `setTransform(dpr, …)` 沒有執行。螢幕縮放為 2 倍時，粒子的座標和大小都只有一半，直到視窗大小改變才恢復正常。

這是在真實的 Google Docs 上測試時發現的既有問題。先前的測試用 1 倍縮放，而且只檢查計算出的座標，所以沒抓到；現在加上檢查實際畫出的像素位置。

## 實作時要注意

- 真正的工具列 popup 關閉時，在 `pagehide` 裡寫入 `chrome.storage` 會遺失（6 次都沒成功）；在 `blur` 和 `visibilitychange` 寫入則 48 次都成功。把 popup 當成分頁開來測，看不出這個差別。
- popover 屬性要放在 shadow root 內的 canvas 上。放在外層的話，頁面若有 `::backdrop { backdrop-filter: … }`，打字時整頁會變模糊。

## 驗證

### 1.0.2 最終結果

直接用送審 zip 的內容，在 Chrome headless 以 2 倍縮放執行，頁面全由本機提供：

| 測試 | 結果 |
|---|---|
| 新測試（第 6–8、10–12、14–16、18–23 項） | 122 項全過 |
| 回歸測試（第 1–5、9、17 項） | 142 項全過 |

以送審前的同一份程式碼另外測過：

| 測試 | 結果 |
|---|---|
| 128 種輸入框樣式，與截圖中的游標比對 | 121 種相符，5 種有偏差（見「已知限制」），2 種截圖中看不到游標，無法比對 |

在真實 Chrome 上另外確認（彈出視窗、深色網頁、勾選方塊和滑桿是用送審前不久的版本）：Google Docs 剛開啟和點擊時沒有粒子，打字後才出現；彈出視窗內看得到粒子，按一次 Esc 就關閉；深色網頁使用亮色粒子；勾選方塊和滑桿不會觸發。

完成後再由一個沒有參與的獨立 agent review，結論是沒有必修問題。它提出的 6 個程式問題都已處理，包含第 11 項的 `<html>` 縮放和第 16 項；其中「輸入框在輸入時被移除」只解決了粒子跑錯地方，最後一個字仍沒有粒子（見「已知限制」）。

### 第一階段的測試（第 1 到 5、9、17 項）

在 Chrome 159 headless 載入真正的 extension，頁面全由本機提供。同一套測試分別跑原始版與修正版（2 倍縮放）：

| 測試 | 原始版 | 修正版 |
|---|---|---|
| 回歸測試 | 75 項通過、63 項失敗 | 141 項全過 |
| 游標位置情境（23 個） | 2 個偏差、1 個無法量測 | 2 個偏差，與原始版相同 |

涵蓋：一般與巢狀 input、textarea、Shadow DOM（含巢狀）、空白行、置中與 RTL、圖片與 @mention、中文輸入法、CSS `zoom` / `scale`、密碼欄、跨網域 iframe、144 種特效切換組合。

另外確認過測試本身有效：把 shadow root 改成 `open` 並拿掉 `!important` 後，測試會失敗。

### 第一階段在真實 Chrome 上的測試

- 舊版：在跨 frame 測試頁的密碼欄輸入假文字，外層網頁全部收到，關閉特效時也一樣。新版收到 0 個字。
- contenteditable 裡的 input：完整收到輸入的文字，游標沒有跑掉。
- Google Docs：打字的 iframe 確定是 `about:blank`，所以舊版的字元轉送在 Docs 從未生效。粒子會隨每次按鍵觸發，套用正確縮放後會出現在游標旁。英文的「文字迴響」正常，光圈疊在剛打的字上。
- Google Docs 的注音輸入：使用者實測，選字確認後「文字迴響」正常出現。

### 第一階段的獨立 review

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
| Nit | Google Docs 選字確認後 80 毫秒內接著打下一個字，光圈可能偏一格 | 當時沒有修，後來已修（第 20 項） |

## 尚未驗證

- **Google Docs 的「擴散漸層」**：還沒在真實 Docs 上看過。它和「文字迴響」用同一個字元來源。
- 真正的 ProseMirror、Lexical、Quill 編輯器，以及 Windows 版 Chrome：只模擬過對應的 DOM 或行為。

## 已知限制

- `type="search"`、`type="number"` 且文字靠右時，粒子會偏右約 15 到 25px（瀏覽器內建按鈕占的寬度）。
- 左右書寫方向混排時，粒子可能偏 4 到 12px。
- 一次確認多個字時，「文字迴響」只顯示最後一個字。
- 頁面在 `input` 事件中移除輸入框時，最後一個字沒有粒子。
- 開啟 Google Docs 後，若第一次輸入沒有按鍵事件，那一次可能沒有粒子；按過任何鍵後恢復正常。
- 頁面呼叫 `document.open()` 後，需要重新整理才會有特效。
- Google Docs 多人共編與游標重建只在模擬頁面測過。
