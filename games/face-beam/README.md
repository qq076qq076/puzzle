# 顏面發光！小鎮大破壞

在此目錄執行 `python3 -m http.server 8174 --bind 127.0.0.1`，開啟 http://127.0.0.1:8174/ 。手機請部署到 HTTPS 站台。直接開啟 HTML 檔無法載入完整模型。使用支援 WebGL 的瀏覽器。

## 已實作階段

1. **表情實驗室**（lab.html）。開啟鏡頭，面向鏡頭放鬆兩秒。青色點標示眉眼、鼻和嘴的位置。強度百分比表示距離觸發門檻的進度。若太難觸發，將靈敏度向右調。若校正時做了表情，放鬆後按「重新校正」。
2. **自由環視**（index.html）。固定在小鎮中央，方向鍵或拖曳環視，R 置中。手機點「體感」後以目前握姿為基準。讓手機朝向自己，跟著上身轉動，或用拖曳補足角度。
3. **小鎮大破壞**。開鏡頭後以頭部轉向和俯仰移動準星，睜大雙眼或皺眉加瞇眼／皺鼻持續照射，也能張嘴炸毀周圍街景。嘟嘴 160 毫秒可持續吹風，放鬆就停。手動可按住空白鍵發射雷射、按 F 放炮、按住 W 吹風，或使用螢幕按鈕。
4. **整合操作**。Esc 暫停，可調整靈敏度或重建城鎮。切換分頁時關閉鏡頭，回到遊戲後可自行重開。

## 驗證

執行 `node --test *.test.mjs` 驗證表情時序、射線命中及重建。瀏覽器從初始視角按 F，確認車站與周邊一起倒塌。重建後用空白鍵持續照射，確認一次只破壞一個目標。開啟鏡頭並轉頭瞄準左右店屋，分別試睜大雙眼、皺眉瞇眼、張嘴。遮鏡後持續雷射應停止。

## 本機依賴

- three.mjs 來自 three 0.160.1，見 LICENSE-three.txt。
- vision_bundle.mjs、wasm/ 來自 @mediapipe/tasks-vision 0.10.22-rc.20250304，見 LICENSE-mediapipe.txt。
- [MediaPipe Face Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) 隨頁面提供，無需遠端推論。
- cannon-es.mjs 來自 cannon-es 0.20.0，見 LICENSE-cannon.txt。

## 材質與破壞

建築使用帶法線及粗糙度貼圖的磚牆、灰泥、屋瓦和路面材質。玻璃、金屬和車漆反射天空。日光陰影隨倒塌更新。命中後依結構分割牆面、屋頂，並讓門窗隨牆板掉落。車輛、街燈、樹木等使用整體剛體翻倒。範圍光炮會產生較強的向外衝力，持續雷射以重力倒塌為主。

物理採固定 1/60 秒步進及簡化盒狀碰撞體。碎片可堆疊，靜止後會固定以降低負擔，吹風會重新推動它們。場景不模擬材料應力或精確斷裂，瓦礫不參與後續瞄準。

## 場景素材

遊戲載入本機 assets 目錄的 [Poly Haven CC0 素材](https://polyhaven.com/license)，共約 21 MB。外部資源不會在遊戲執行時請求。RGBELoader.js 來自與 Three.js 相同版本的 examples/jsm/loaders，調整為本機模組匯入。

- [磚牆](https://polyhaven.com/a/brick_wall_001)、[灰泥](https://polyhaven.com/a/grey_plaster)、[陶瓦](https://polyhaven.com/a/clay_roof_tiles)、[柏油](https://polyhaven.com/a/asphalt_02)、[鋪面](https://polyhaven.com/a/concrete_pavement) 使用 1K 色彩、OpenGL 法線與粗糙度貼圖。
- [樹木](https://polyhaven.com/a/tree_small_02) 採用枝幹、葉片和透明遮罩材質，搭配程序分枝及遠近兩種密度的樹冠。
- [路燈](https://polyhaven.com/a/street_lamp_01) 使用 1K 材質，lamp.bin 為 meshoptimizer 精簡後的三角網格。
- [天空環境](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) 使用 2K HDR 全景。

## 手機效能

- 啟動時依主要指標裝置與視窗短邊決定渲染模式，旋轉手機不會重建場景。手機保留彩色材質和立體光束，使用簡化光照與天空，省略即時陰影、HDR 環境、法線和粗糙度貼圖。
- 手機依相機視野篩選物件，倒塌後依碎片新位置判斷可見性。畫面最多約 44 萬像素，持續掉幀時降到約 22 萬。物理採 1/40 秒步進，每幀最多補算 3 步，減少遠景裝飾、碎片與揚塵。
- 手機鏡頭優先使用 480 像素寬、20 FPS。辨識間隔至少 65 毫秒，每次僅處理最新的一幀。支援的瀏覽器使用 Web Worker，初始化或推論失敗時切回主執行緒。暫停、關閉或重新校正後會忽略尚未完成的舊結果。
