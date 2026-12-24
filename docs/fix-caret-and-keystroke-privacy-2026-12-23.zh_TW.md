# TypeSpark 1.0.2 修正紀錄（共 23 項）

- 日期：2026-12-23（同日送審）
- 修改前的版本：1.0.1（`7f3fe02`）
- 相關 commit：`e45f083`、`cc99fe6`、`17e7f39`
- 修改範圍：`content/`、`popup/`、`shared/`

## 總覽

| 分類 | 項目 |
|---|---|
| 會影響打字或隱私 | 1 – 4 |
| 特效失效或看不到 | 5 – 8 |
| 位置不準 | 9 – 11 |
| 顏色、速度與顯示 | 12 – 16 |
| Google Docs | 17 – 21 |
| 設定 | 22 – 23 |

除了第 20 項，其他都是 1.0.1 就有的問題。第 20 項是第 17 項的第一版修法帶來的，發布前已修正。

README 和 `docs/implementation.md` 也一併更新到符合現在的做法。

## 會影響打字或隱私

### 1. 可編輯區塊裡的 input 會掉字

- **問題**：`<input>` / `<textarea>` 放在 contenteditable 容器裡時，輸入 `hello` 只剩 `h`。
- **原因**：這種 input 的 `isContentEditable` 也是 `true`，而 `detect()` 先判斷它，就把 input 當成 contenteditable 處理。input 的游標存在元素內部（`selectionStart`），document 的 selection 只給得出 input 外面的位置。程式量不到游標，就走到會改動 selection 的 Method 4（見第 2 項），把游標移出 input，後面的字就打不進去。
- **修法**：先判斷 `tagName` 是不是 `INPUT` / `TEXTAREA`，再判斷 `isContentEditable`。
- **位置**：`content/caret-detector.js` 的 `detect()`

### 2. Shadow DOM 編輯器裡文字遺失或順序錯亂

- **問題**：在 Shadow DOM 裡的編輯器打字，文字會不見或順序錯亂。
- **原因**：有兩個問題疊在一起。
  - `window.getSelection()` 看不到 shadow root 裡面，只會回傳外面的位置。
  - 前面的方法都量不到游標時，Method 4 會在網頁插入一個 `<span>` 量位置，移除後再用 `removeAllRanges()` 加 `addRange()` 還原 selection。但存下來的位置本來就不是真正的游標，「還原」等於把游標移走。
- **修法**：偵測游標時只讀取，不再改動網頁的 DOM 和 selection。
  - 移除原本的 Method 4。
  - 改用 `el.getRootNode().getSelection()` 讀取 shadow root 內真正的游標，並確認它在該元素裡。
  - 新增 `_caretFromNeighbours()`：Chrome 量不到游標時（空白行、圖片或 @mention 旁邊），改量旁邊現有的內容。
- **位置**：`content/caret-detector.js` 的 `_getCaretFromContentEditable()`、`_caretFromNeighbours()`

### 3. iframe 裡打的字會被外層網頁讀到

- **問題**：在 iframe 裡打的字（包含密碼）會被外層網頁讀到，關閉特效也一樣。
- **原因**：為了讓 Google Docs 的「文字迴響」和「擴散漸層」拿到字元，每個 iframe 都用 `postMessage(..., '*')` 把按鍵送給 `window.top`。這段程式在所有網站都會執行，沒有排除密碼欄，也沒有檢查特效是否啟用；而 `'*'` 代表不限制接收對象，外層網頁只要監聽 `message` 就收得到。
- **修法**：移除轉送，不再發送任何訊息。改由 Google Docs 的最上層頁面直接監聽同源的打字 iframe（見第 17 項）。
- **位置**：`content/content.js` 的 `init()`、`hookTypingFrame()`

### 4. 輸入內容出現在網頁 DOM

- **問題**：在 input、textarea 打的字會以明文出現在網頁 DOM，網站的程式讀得到。
- **原因**：瀏覽器不提供 input 游標的座標，所以程式用一個隱藏的 `<div>`（mirror）複製輸入內容來量位置。mirror 原本直接放在 `<body>` 裡。
- **修法**：把 mirror 放進 closed shadow root，網頁讀不到。外層容器的樣式都加上 `!important`，避免網頁的 `body > div { min-height: 100vh }` 這類規則讓它蓋住頁面。
- **位置**：`content/caret-detector.js` 的 `_getMirror()`

## 特效失效或看不到

### 5. 播放中切換特效，畫面卡住

- **問題**：動畫還沒播完就切換特效，粒子會停在畫面上，繼續打字也不恢復。切到 firefly、bubble、diffuse 時會發生。
- **原因**：引擎用「目前的特效」更新所有粒子，包括舊特效產生的。舊粒子沒有新特效需要的欄位，座標或半徑算出 `NaN`，`createRadialGradient()` 丟出例外，下一個影格就不會再排程。
- **修法**：每顆粒子記住產生它的特效（`p.effect`），用原本的特效播完；新打的字才用新特效。
- **位置**：`content/particle-engine.js` 的 `_acquire()`、`_tick()`

### 6. `<dialog>`、popover、全螢幕內看不到粒子

- **問題**：在彈出視窗、popover 或全螢幕元素裡打字，看不到粒子。
- **原因**：這些元素位於瀏覽器的 top layer，永遠畫在一般內容上面。canvas 只靠 `z-index`，設到最大值也蓋不過。
- **修法**：canvas 設為 `popover="manual"`，也能進入 top layer。top layer 中最後開啟的在最上面，所以每次產生粒子時都重新顯示一次。`manual` 不影響網頁自己的 popover、焦點和 Esc。
- **注意**：popover 屬性要放在 shadow root 內的 canvas 上。放在外層的話，網頁若有 `::backdrop { backdrop-filter: … }`，打字時整頁會變模糊。
- **位置**：`content/canvas-manager.js` 的 `init()`、`show()`

### 7. canvas 被網頁移除後，特效不再出現

- **問題**：有些網頁會重建整頁內容，之後特效就消失，要重新整理才會恢復。
- **原因**：canvas 只在載入時加入網頁一次。被移除後，程式仍然畫在已經不在頁面上的 canvas。
- **修法**：每次產生粒子時檢查 canvas 是否還在頁面上，不在就加回去。
- **位置**：`content/canvas-manager.js` 的 `show()`

### 8. 低強度時部分特效沒有粒子

- **問題**：強度調低後，有些特效打字時不出現粒子。
- **原因**：粒子數是「隨機數量 × 強度」後無條件捨去，小於 1 就變成 0。例如強度 0.1 時，bubble、firefly、sparkle 一定是 0 顆；electric、ripple 在 0.25 以下也是。
- **修法**：用 `Math.max(1, …)` 保證每次至少一顆。原本有粒子的情況，數量不變。
- **位置**：`content/effects/` 下除了 echo、diffuse 以外的 10 個特效

## 位置不準

### 9. Retina 螢幕上粒子出現在左上方

- **問題**：螢幕縮放為 2 倍時，粒子的座標和大小都只有正確值的一半，直到視窗大小改變才恢復。
- **原因**：`CanvasManager.init()` 先呼叫 `_resizeCanvas()`，之後才取得 `_ctx`。`_resizeCanvas()` 執行時還沒有 context，所以第一次的 `setTransform(dpr, …)` 被跳過。
- **修法**：先取得 context，再計算尺寸。
- **為什麼之前沒抓到**：原本的測試用 1 倍縮放，而且只檢查計算出的座標。現在改用 2 倍縮放，並檢查實際畫出的像素位置。
- **位置**：`content/canvas-manager.js` 的 `init()`

### 10. 部分 input、textarea 的粒子偏掉

- **問題**：輸入框有內距、邊框、連續空白、高度較高或內容捲動時，粒子不在游標旁。
- **原因與修法**：mirror 的排版和真正的輸入框有五處不同。

| 原因 | 修法 |
|---|---|
| 寬度直接用輸入框的外框寬度；邊框只複製了寬度、沒複製樣式，等於沒有邊框。換行位置和起點因此不同 | mirror 改為對應 padding box，再另外加上邊框的位移 |
| textarea 的寬度沒有扣掉捲軸 | 改用不含捲軸的 `clientWidth` |
| input 用 `white-space: nowrap`，連續空白會併成一個 | 改用 `pre` |
| 瀏覽器會把 input 的文字垂直置中，mirror 的文字則靠上 | input 的垂直位置改由內容區的高度計算 |
| `input` 事件觸發時，瀏覽器還沒把游標捲進畫面，讀到的是舊的捲動位置 | 用 `setTimeout` 等事件結束後再測量 |

- **位置**：`content/caret-detector.js` 的 `_getCaretFromInputable()`、`content/content.js` 的 `_onInput()`

### 11. 網頁使用 `zoom` 或 `scale` 時，粒子畫錯位置

- **問題**：輸入框或整個網頁被 CSS 縮放時，粒子偏離游標。
- **原因**：有兩種情況。
  - 輸入框的位置是縮放後的螢幕像素，mirror 不在被縮放的容器裡，量到的是縮放前的像素，兩者直接相加就會偏。
  - `<html>` 設了 `zoom` 時，canvas 也在 `<html>` 裡，已經正確的座標又被放大一次。
- **修法**：先用縮放前的像素計算游標在輸入框內的位移，再依輸入框的實際顯示比例換算。`<html>` 的 `zoom` 則在 canvas 上設定倒數抵銷。
- **位置**：`content/caret-detector.js` 的 `_scale()`、`content/canvas-manager.js` 的 `show()`

## 顏色、速度與顯示

### 12. 深色網頁被當成淺色

- **問題**：部分深色網頁用了給淺色背景的配色，粒子看不清楚。
- **原因**：判斷背景色的程式有四個漏洞，找不到背景時又一律當成淺色。
  - 只認得 `rgb()` / `rgba()`，遇到 `oklch()`、`lab()` 等格式就略過。
  - 往上找到 `<html>` 之前就停了，讀不到設在 `<html>` 的背景。
  - 遇到 shadow root 就停，讀不到外面的背景。
  - 透明度 0.1 以上就當成不透明，沒有和下層的顏色混合。
- **修法**：
  - 把顏色畫在 1×1 的 canvas 上再讀回來，瀏覽器支援的 CSS 顏色都能換算。
  - 往上找到 `<html>` 和 shadow root 外，直到遇見不透明的背景或背景圖片，並把途中的半透明圖層疊起來計算。
  - 沒找到不透明的背景時，依文字顏色推測：文字很亮，背景就當成深色。
- **位置**：`content/content.js` 的 `_detectIsDarkBg()`、`_luminance()`

### 13. 120Hz 螢幕的動畫比 60Hz 快一倍

- **問題**：同一個特效在不同螢幕上的速度不同。
- **原因**：每個影格更新一次粒子，速度和壽命都以影格計算。120Hz 每秒更新 120 次，60Hz 只有 60 次。
- **修法**：依實際經過的時間推進，每步固定 1/120 秒。60Hz 螢幕每個影格走兩步，所有螢幕都是原本 120Hz 的速度。分頁切走再回來時，最多補 100 毫秒，不會一次跳太多。
- **位置**：`content/particle-engine.js` 的 `_stepsDue()`、`_tick()`

### 14. emoji 變成亂碼

- **問題**：輸入 emoji 時，「文字迴響」和「擴散漸層」顯示亂碼。
- **原因**：用 `slice(-1)` 取最後一個字，但一個 emoji 通常由兩個以上的 UTF-16 單位組成，這樣只會取到半個。
- **修法**：用 `Intl.Segmenter` 取最後一個完整字元。
- **位置**：`content/content.js` 的 `_lastChar()`

### 15. 勾選方塊、滑桿等操作也會觸發粒子

- **問題**：操作 checkbox、radio、range、`<select>` 時會出現粒子。
- **原因**：這些元件也會發出 `input` 事件，而程式只排除了密碼欄。
  - checkbox、radio、range 都是 `<input>`，被當成文字框處理。
  - `<select>` 會進入尋找自訂編輯器游標的流程，頁面上有 CodeMirror 這類編輯器時，粒子會出現在編輯器的游標處。
- **修法**：`<input>` 只接受 text、search、url、tel、email、number 六種，`<select>` 直接略過。
- **位置**：`content/caret-detector.js` 的 `TEXT_INPUT_TYPES`、`detect()`

### 16. 影響網頁的 `body > :last-child` 樣式

- **問題**：開始打字後，網頁中套用 `body > :last-child` 的樣式可能失效。
- **原因**：測量用的容器加在 `<body>` 最後面，取代了網頁原本的最後一個元素。
- **修法**：改放在 `<html>` 下。`<body>` 本身可編輯時，也不會混進使用者的內容。
- **位置**：`content/caret-detector.js` 的 `_getMirror()`

## Google Docs

Google Docs 的文字畫在 canvas 上，打字發生在一個隱藏的 iframe，畫面上的游標則是最上層頁面的 `.kix-cursor-caret` 元素。所以在 Docs 裡是觀察這個元素的移動來觸發特效，再從 iframe 取得輸入的字元。

### 17. 拿不到輸入的字，中文選字後沒有特效

- **問題**：「文字迴響」和「擴散漸層」在 Docs 沒有作用；用中文輸入法選字確認後，也沒有特效。
- **原因**：
  - 打字的 iframe 是 `about:blank`，extension 不會注入這種 iframe，所以第 3 項的按鍵轉送在 Docs 從未生效。
  - Docs 在選字過程中就會顯示文字，按下確認時游標可能不再移動，而原本只有游標移動才會觸發特效。
  - Docs 的輸入元素使用 `EditContext`，選字完成事件（`compositionend`）只發給 `EditContext` 物件，不會發給 DOM。
- **修法**：
  - 由最上層頁面直接監聽 iframe 的 `keydown`，取得英文和數字。輸入法的原始按鍵（注音、拼音）會略過。
  - 同時在 DOM 和 `editContext` 監聽 `compositionend`，取得組好的字。
  - 選字完成後最多等 80 毫秒：游標有移動就由移動觸發，沒有就直接觸發，兩種情況都只觸發一次。
- **位置**：`content/content.js` 的 `hookTypingFrame()`、`onKey()`、`onComposed()`

### 18. 多人編輯時，可能跟到別人的游標

- **問題**：多人同時編輯時，粒子可能出現在別人的游標旁。
- **原因**：每位編輯者的游標都是 `.kix-cursor-caret`，程式取頁面上第一個看得見的，不一定是自己的。
- **修法**：只認 `#kix-current-user-cursor-caret` 所在的游標。找不到時不顯示特效，不用別人的代替。
- **位置**：`content/caret-detector.js` 的 `findDocsCaret()`

### 19. Docs 重建游標後，特效失效

- **問題**：Docs 移除游標元素再建一個新的之後，特效就不再出現，要重新整理才會恢復。
- **原因**：程式只在開始時找一次游標，之後一直觀察已被移除的舊元素；舊元素的高度是 0，所以每次都略過。
- **修法**：在游標變動和每次按鍵時，檢查游標是否還在頁面上，不在就重新尋找並觀察。觀察範圍也擴大到游標的外層容器。
- **位置**：`content/content.js` 的 `watchCursor()`

### 20. 選字確認後立刻打字，特效偏一格

- **問題**：選字確認後 80 毫秒內接著打下一個字，前一個字的特效會畫在下一格。
- **原因**：第 17 項在選字完成後會等 80 毫秒。這段時間內打了下一個字，游標就先移走了。
- **修法**：下一個按鍵或下一次組字開始時，先把上一個字的特效畫出來，再處理新的輸入。
- **位置**：`content/content.js` 的 `flushComposed()`

### 21. 還沒打字就噴粒子

- **問題**：剛打開文件、還沒打字，就出現粒子。
- **原因**：程式把游標的任何移動都當成打字，但 Docs 載入時也會移動游標。而且位置是以視窗座標比較，捲動頁面也會被當成移動。
- **修法**：按過第一個鍵之後才開始反應；位置改成相對於游標的外層容器計算，捲動不再算移動。
- **位置**：`content/content.js` 的 `onKey()`、`cursorPos()`

## 設定

### 22. 快速拖曳強度滑桿，設定可能沒存到

- **問題**：快速拖曳強度滑桿時，後面的變更可能沒有存進去。
- **原因**：滑桿每動一格就寫入一次 `chrome.storage.sync`，而它每分鐘只接受 120 次寫入，超過的會被拒絕。
- **修法**：拖曳時最多每 600 毫秒寫入一次；popup 失去焦點或隱藏時，立刻補寫最後的值。
- **注意**：補寫不能放在 `pagehide`。真正的工具列 popup 關閉時，在 `pagehide` 寫入會遺失（6 次都沒成功），在 `blur` 和 `visibilitychange` 寫入則 48 次都成功。把 popup 當成分頁開來測，看不出這個差別。
- **位置**：`popup/popup.js` 的 `_saveIntensity()`

### 23. 設定被清空後，沒有恢復成預設值

- **問題**：儲存的設定被清空後，已開啟的網頁不會恢復預設值，特效會直接停用。
- **原因**：設定被清空時，`chrome.storage.onChanged` 給的 `newValue` 是 `undefined`，程式直接拿它蓋掉目前的設定，`enabled` 變成 `undefined` 就等於關閉。
- **修法**：讀到空值時改用 `DEFAULT_SETTINGS`。預設值原本在三個檔案各寫一份，現在只在 `shared/constants.js` 定義一次。
- **位置**：`content/settings-bridge.js` 的 `init()`、`shared/constants.js`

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
| Must fix | mirror 的外層容器在某些網頁樣式下會蓋住整頁 | 已修（見第 4 項） |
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
