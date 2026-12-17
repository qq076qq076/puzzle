# 顏面發光！小鎮大破壞

在此目錄執行 `python3 -m http.server 8174 --bind 127.0.0.1`，開啟 http://127.0.0.1:8174/ 。手機請部署到 HTTPS 站台。直接開啟 HTML 檔無法載入完整模型。建議使用支援 WebGPU 或 WebGL 2 的瀏覽器。

首頁會預載城鎮。按「開始遊戲」後允許鏡頭權限，正視鏡頭並放鬆兩秒。臉部校正與城鎮載入都完成後，才會顯示城鎮並開放所有操作。

## 已實作階段

1. **表情實驗室**（lab.html）。開啟鏡頭，面向鏡頭放鬆兩秒。青色點標示眉眼、鼻和嘴的位置。強度百分比表示距離觸發門檻的進度。若太難觸發，將靈敏度向右調。若校正時做了表情，放鬆後按「重新校正」。
2. **自由環視**（index.html）。固定在小鎮中央，方向鍵或拖曳環視，R 置中。手機點「體感」後以目前握姿為基準。讓手機朝向自己，跟著上身轉動，或用拖曳補足角度。
3. **小鎮大破壞**。開鏡頭後以頭部轉向和俯仰移動準星，手指靠近任一側太陽穴 150 毫秒即可持續照射，移開 130 毫秒後停止。張嘴 200 毫秒後光炮跟隨頭部掃射，閉嘴 100 毫秒後停火。嘟嘴 160 毫秒可持續吹風，放鬆就停。手動可按住空白鍵發射雷射、按住 F 放炮、按住 W 吹風，或使用螢幕按鈕。
4. **火砲**。在鏡頭內伸出拇指和食指比「七」，食指朝上保持約 0.07 秒。看到「向前指」後，將同一隻手的食指轉向鏡頭即可，轉動時拇指可以放鬆。持續前指不會連發。若動作不易辨識，可在暫停選單提高「觸發靈敏度」。用頭部控制準星。手動可按 G 或點一下火砲按鈕。
5. **整合操作**。Esc 暫停，可調整靈敏度或重建城鎮。遊戲內沒有關閉鏡頭按鈕。切換分頁時會釋放鏡頭並返回首頁，再次開始需重新校正。

## 驗證

執行 `node --test *.test.mjs` 驗證表情時序、射線命中及重建。在瀏覽器確認首頁不會請求鏡頭，拒絕授權可重試，遮住鏡頭無法進場。完成校正後從初始視角按 F，確認車站與周邊一起倒塌。重建後用空白鍵持續照射，確認一次只破壞一個目標。轉頭瞄準左右店屋，分別試手指靠近左右眼角、移開手、張嘴。單獨睜眼或皺眉不應發射。遮鏡後持續雷射應停止。

## 本機依賴

- Three.js 0.183.2 與同版的 GLTFLoader、HDRLoader、KTX2Loader、GTAONode、FXAANode，見 LICENSE-three.txt。three.mjs 提供共用入口。
- Meshoptimizer 1.1.1 解碼壓縮模型，見 vendor/LICENSE-meshoptimizer.md。
- vision_bundle.mjs、wasm/ 來自 @mediapipe/tasks-vision 0.10.22-rc.20250304，見 LICENSE-mediapipe.txt。
- [MediaPipe Hand Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) 在裝置端偵測雙手，依眼角間距與傾斜角度判定指尖是否靠近太陽穴。
- [MediaPipe Face Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) 隨頁面提供，無需遠端推論。
- @dimforge/rapier3d-compat 0.19.3 使用內嵌 WASM。Rapier 與 Basis Universal 轉碼器採 Apache 2.0，授權全文見 LICENSE-mediapipe.txt。

## 材質與破壞

街區包含磚造街屋、陽台公寓和玻璃商辦。近景額外呈現逃生梯、屋頂冷氣機、窗框和立體店招。窗面和店招圖集在本機產生。建築使用帶法線及粗糙度貼圖的磚牆、灰泥、屋瓦和路面材質。玻璃、金屬和車漆反射天空。日光陰影隨倒塌更新。命中後依結構分割牆面、屋頂，並讓門窗隨牆板掉落。車輛、街燈、樹木等使用整體剛體翻倒。範圍光炮會產生較強的向外衝力，持續雷射以重力倒塌為主。

物理採固定 1/60 秒步進及簡化盒狀碰撞體。碎片可堆疊，靜止後會固定以降低負擔，吹風會重新推動它們。場景不模擬材料應力或精確斷裂，瓦礫不參與後續瞄準。

## 場景素材

遊戲載入本機 assets 目錄的 [Poly Haven CC0 素材](https://polyhaven.com/license)，遊戲執行時只請求同站台的資源。

- [磚牆](https://polyhaven.com/a/brick_wall_001)、[灰泥](https://polyhaven.com/a/grey_plaster)、[陶瓦](https://polyhaven.com/a/clay_roof_tiles)、[柏油](https://polyhaven.com/a/asphalt_02)、[鋪面](https://polyhaven.com/a/concrete_pavement) 使用 1K 色彩、OpenGL 法線與粗糙度貼圖。
- [樹木](https://polyhaven.com/a/tree_small_02) 採用枝幹、葉片和透明遮罩材質，搭配程序分枝及遠近兩種密度的樹冠。
- [路燈](https://polyhaven.com/a/street_lamp_01) 使用 1K 材質，lamp.bin 為 meshoptimizer 精簡後的三角網格。
- [天空環境](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) 使用 2K HDR 全景。

## 模型與貼圖管線

- 建築主體、招牌及道路由程式組合。assets/modules.glb 包含以 Blender 製作的三段式入口與屋頂空調、帶不規則斷面的牆板。模組的天空光與遮蔭烘焙到頂點色。模型以 Meshopt 壓縮，載入失敗時使用原有幾何模型。
- 玩家站位固定，依建物距離在建城時選擇細節。預載時組合各棟牆板的破裂配置，命中後才建立動態 Rapier 剛體。屋頂依原本斜率分塊。
- 五組建築與路面材質使用 KTX2。色彩、粗糙度用 ETC1S，法線用 UASTC。手機僅載入色彩層。缺少硬體壓縮支援或個別載入失敗時沿用 JPG。
- 自動選擇 WebGPU 或 WebGL 2。網址加上 `?renderer=webgl` 可測試備援。桌機 WebGPU 採半解析度 GTAO 與 FXAA，手機及 WebGL 路徑保留烘焙光照。完全被同一實體牆擋住的物件可略過繪製，拆除遮擋物後會重新判斷。桌機保留街道小物件的多重採樣邊緣。
- 重製資產與更新函式庫的步驟見 [tools/README.md](tools/README.md)。執行遊戲或部署靜態站台不需重新建置。

## 渲染與辨識效能

- 啟動時依主要指標裝置與視窗短邊決定渲染模式，旋轉手機不會重建場景。手機保留彩色材質和立體光束，使用簡化光照與天空，省略即時陰影、HDR 環境、法線和粗糙度貼圖。
- 桌機和手機都依相機視野篩選物件，重用可見的模型資料，只上傳變更範圍。倒塌後依碎片新位置判斷可見性。桌機更新陰影時保留完整城鎮，讓視野外的建築仍能投影。
- 手機畫面最多約 44 萬像素，持續掉幀時降到約 22 萬。物理採 1/40 秒步進，每幀最多補算 3 步，減少遠景裝飾、碎片與揚塵。
- 手機鏡頭優先使用 480 像素寬、20 FPS。辨識間隔至少 65 毫秒，每次僅處理最新的一幀。桌機和手機在支援的瀏覽器使用 Web Worker，初始化或推論失敗時切回主執行緒。暫停、關閉或重新校正後會忽略尚未完成的舊結果。
