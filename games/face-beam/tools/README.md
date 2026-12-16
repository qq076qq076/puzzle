# 重建本機資產

從 games/face-beam 目錄執行。只需在變更模型、貼圖或升級相依版本時建置，遊戲直接讀取 assets 與 vendor 下的成品。建議使用 Python 3.13 和獨立暫存環境，避免將工具安裝到靜態站台。

```sh
build=$(mktemp -d)
python3.13 -m venv "$build/venv"
"$build/venv/bin/python" -m pip install bpy==5.3.1
npm install --prefix "$build" --ignore-scripts three@0.183.2 esbuild@0.25.12 \
  meshoptimizer@1.1.1 @dimforge/rapier3d-compat@0.19.3 @gpu-tex-enc/basis@1.16.4 \
  @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1
export BEAM_MODULES="$build/node_modules"
node tools/vendor.mjs
"$build/venv/bin/python" tools/models.py "$build/modules.glb"
node tools/compress.mjs "$build/modules.glb"
# macOS Apple Silicon。其他平台請將路徑換成對應的 basisu 目錄。
PATH="$BEAM_MODULES/@gpu-tex-enc/basis/bin/darwin-arm64:$PATH" sh tools/textures.sh
node --test *.test.mjs
```

模型使用公尺，Blender 的負 Y 軸面向街道。輸出 GLB 後會轉為正 Z 軸朝向街道。模型需保留頂點色、法線和節點名稱。請勿單獨替換 Three.js 主程式，WebGPU、TSL、載入器與轉碼器要使用同一版本。
