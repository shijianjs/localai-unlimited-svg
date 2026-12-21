# UI 层：SVG 工作台 add-on

这一层验证 LocalAI 的 add-on UI 扩展点：插件页面不新增后端 API，直接用宿主提供的 `sdk.core.fetch` 调同源核心路由 `/v1/chat/completions`，拿到 SVG 文本后在浏览器里渲染。

## 产物

```text
addons/svg-workbench/
  manifest.json                 add-on 清单（UI page: workbench）
  main.go                       LocalAI 官方 idle 运行时
  Dockerfile                    构建 linux/amd64 可执行文件
  ui/src/index.jsx              页面：上传、调参、反复试验、批量、预览/下载
  ui/src/prepare-image.js       与 PIL 逐像素一致的 2048² 灰底预处理
  ui/src/svg.js                 SVG 提取、data URL、复制、下载
  ui/src/style.css              只用 --dk-* 主题变量
```

打包结果：`dist/addons/svg-workbench-0.1.0-linux-amd64.zip`（不提交，构建产生）。

## 为什么是 UI-only + idle

LocalAI 的 add-on 契约要求每个 add-on 都有可执行文件，即使它只有页面、没有工具。官方 SDK 提供了 `pkg/addons/sdk/idle`：它说协议、声明无工具、拒绝所有操作，正好用于纯页面插件。

所以这里分两层：

- Go 可执行文件：只负责让宿主把 add-on 启动起来，不参与推理。
- 浏览器页面：所有参数、请求、结果和历史都在页面里；推理请求走宿主核心 API，权限与登录用户一致。

## 请求形态

页面发出的请求与本地 demo 的 `llama_backend.py` 一致：

```json
{
  "model": "unlimited-svg-q5_k_m",
  "messages": [{
    "role": "user",
    "content": [
      { "type": "image_url", "image_url": { "url": "data:image/png;base64,..." } },
      { "type": "text", "text": " SVG:" }
    ]
  }],
  "temperature": 0,
  "top_p": 0.95,
  "top_k": 64,
  "max_tokens": 16384,
  "stream": false
}
```

- `model` 从 `GET /v1/models` 里筛 `unlimited-svg-*`，没有模型源时回退 `unlimited-svg-q5_k_m`。
- 图片先在浏览器里按 2048×2048 灰底 pad，再转 PNG data URL；不把原图传到别处。
- 返回文本用 `/<svg\b[\s\S]*?<\/svg>/i` 提取，端上拼 `data:image/svg+xml;charset=utf-8,...` 预览。
- 同一张图的多次结果按 `T1`、`T2`… 保存在内存里，直到手动清空；批量生成按图片顺序串行执行，可取消。

## 图像预处理为什么不用 canvas drawImage

`drawImage` 的缩放核由浏览器决定，1px 细线会被糊掉；Unlimited-SVG 的贪心解码对输入很敏感。`prepare-image.js` 按 Pillow 的 8bpc 重采样路径实现：

1. `createImageBitmap(file, { imageOrientation: 'from-image' })` 做 EXIF 方向。
2. 画到白底 canvas，等价于 PIL 的透明像素合成白底。
3. 用 `ImageOps.pad` 的等比缩放公式算目标尺寸。
4. 可分离 BICUBIC（a=-0.5，support=2，缩小按 `max(1, in/out)` 放大 support）。
5. 权重按 `normalize_coeffs_8bpc` 量化到 22 位定点；水平 pass 的结果先转回 8 位，再做垂直 pass。
6. 居中贴到 2048×2048、`rgb(127,127,127)` 的画布上。

实测同一输入（合成 1400×1000 测试图和真实 1400×1000 截图）下，与本地 demo 的 `prepare_image` 输出逐像素一致（max diff 0）。

## 构建

```bash
# 1. 前端 bundle
cd addons/svg-workbench/ui
npm install
node build.mjs

# 2. Go 可执行文件（需要 Docker 和 LocalAI 源码）
#    LocalAI 的 module path 没有 /v5 后缀，不能直接 require v5.2.0；
#    Dockerfile 用命名构建上下文把本地 LocalAI 源码 replace 进容器。
docker build --build-context localai=/path/to/LocalAI \
  -f addons/svg-workbench/Dockerfile \
  --output type=local,dest=addons/svg-workbench/dist \
  addons/svg-workbench

# 3. 打包（写 zip-manifest.json，LocalAI 本地文件安装必需）
python scripts/package_addon.py
```

也可以直接跑 `bash scripts/build_addon.sh`（默认 `LOCALAI_SRC` 指向本机 LocalAI 源码）。

## 安装

```bash
python scripts/install_addon.py --url http://localhost:6547
```

安装走 LocalAI 的本地文件流程：上传 zip → host-grants preview → install → start。登录关闭时，LocalAI 会把浏览器侧 add-on 授权锁住，需要临时用 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true` 重启，安装完再去掉；本 add-on 不请求 hostOperations，但上传/安装路由本身仍受这个部署开关约束。

安装成功后宿主应显示：

```text
id: svg-workbench
state: running
hasUI: true
mainPage: /app/addons/svg-workbench/workbench
```

## 已验证的边界

- `manifest.json`、`zip-manifest.json`、可执行文件权限、UI 资产路径都被 LocalAI 接受。
- 页面能正常渲染，无 console/page error；上传图片后预处理完成，卡片显示 `输入 2048×1463（原图 1400×1000）`。
- 用路由拦截模拟 `/v1/chat/completions` 返回一个 SVG，页面能正确显示 `T1` 结果、耗时、token 数和预览；请求体里的模型、采样参数、` SVG:` 文本和 PNG data URL 都符合预期。
- 真实推理仍需 patched gRPC 后端和模型文件就位；这是下一步端到端验证的内容。
