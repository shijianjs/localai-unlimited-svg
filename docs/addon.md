# UI 层：图片转 SVG add-on

这一层验证 LocalAI 的 add-on UI 扩展点：插件页面不新增后端 API，直接用宿主提供的 `sdk.core.fetch` 调同源核心路由 `/v1/chat/completions`，拿到 SVG 文本后在浏览器里渲染。

## 产物

```text
addons/image-to-svg/
  manifest.json                 add-on 清单（UI page: convert）
  main.go                       LocalAI 官方 idle 运行时
  Dockerfile                    构建 linux/amd64 可执行文件
  ui/src/index.tsx              页面：工作区/历史双 tab、上传、调参、反复试验、批量、流式预览、详情弹窗
  ui/src/types.ts               共享领域类型（Settings / Attempt / HistoryRecord / WorkItem…）
  ui/src/prepare-image.ts       与 PIL 逐像素一致的 2048² 灰底预处理
  ui/src/svg.ts                 SVG 提取、data URL、复制、下载
  ui/src/history.ts             IndexedDB 归档（每条为一条已完成 attempt，独立于工作区）
  ui/src/replay.ts              LiveSvg 增量渲染器 + 按可见图形派生回放帧
  ui/src/style.css              只保留布局与 SVG 专用样式（预览/回放/对比/参数提示）
  ui/tsconfig.json              TypeScript 严格模式配置（jsxFactory: h，noEmit）
  ui/sdk.d.ts                   宿主 SDK 类型声明（sdk.React / sdk.ui / sdk.core.fetch / sdk.notify）
```

UI 源码用 TypeScript（`.ts` / `.tsx`）。`npm run typecheck` 跑 `tsc --noEmit`，`npm run build` 用 esbuild 直接编译 `index.tsx`；
`import type * as React from 'react'` 会被 esbuild 完全擦除，bundle 仍不 import React、不调用 `require()`，继续由宿主通过 SDK 注入 React。

## 控件全部使用宿主官方组件库（sdk.ui）

该组件库不是 npm 包，而是宿主前端 `core/http/react-ui` 内置组件，通过运行时注入的 `sdk.ui` 提供（SDK 版本 2，manifest 声明 `ui.sdk: {min:2, max:2}`）。和 `sdk.React` 同一机制——插件 bundle 不能 `import React`，同理不能 `import LocalAI UI`。

**关于 `ui/sdk.d.ts`**：它不是上游发布的官方类型包，而是本插件按 `SDK_VERSION = 2` 自维护的一份类型声明，仅覆盖本页面用到的 SDK 与 `sdk.ui.*` 组件签名，用于 `npm run typecheck`。上游 `core/http/react-ui` 为纯 JS/JSX，未随包提供 `.d.ts`（SDK 2 暴露的是受控白名单接口，随宿主版本走，并非面向外部生态的公共组件库）。因此若上游把 SDK 升到 3 或调整组件 props，需同步核对并更新这一份声明；`npm run typecheck` 校验的是本插件与这份声明的一致性，不代表上游运行时契约的类型保证。

页面所有标准控件都走 `sdk.ui.*`，不再自拼 HTML 控件与样式：

| 用途 | 组件 |
|---|---|
| 页头、标题与简介 | `PageHeader` |
| 所有按钮（含主按钮、删除、小按钮） | `Button`（`variant` / `size` / `icon`） |
| 参数区、字段标签、下拉与数字输入 | `Section`、`Field`、`Select`、`TextInput` |
| 错误提示 | `Callout`（`tone="error" role="alert"`） |
| 工作区/历史与详情四 tab | `TabSwitch` |
| 源码块、操作按钮组、空状态、流式状态、说明文字 | `Code`、`Actions`、`EmptyState`、`StatusChip`、`Text` |

`style.css` 只保留宿主组件库没有覆盖的部分：栅格/卡片布局、SVG 预览与流式宿主、回放舞台、对比双栏、参数旁 hover/focus 的 `ⓘ` 提示气泡（宿主无 tooltip 原语），以及宽详情弹窗外壳。所有颜色/圆角/字号仍用 `--dk-*` 主题令牌。

**详情弹窗容器为何自绘**：`sdk.ui.Modal` 的 `maxWidth` 只用于 `parseInt(...) > 600` 判断是否 `wide`，而 `wide` 写死 `min(720px, 100%)`，传 `1200px` 仍是 720px；对比两栏各 327px、图片 305px，比卡片预览还小。并且 `Modal` 用 `createPortal` 渲染到 `document.body`，脱离带 `data-addon="image-to-svg"` 的根容器，宿主作用域化的 CSS `:where([data-addon="image-to-svg"]) ...` 够不到 `.dk-dialog`，无法从插件侧加宽。所以详情弹窗外壳（遮罩/Escape/1280px 宽盒）自绘，内部控件仍全部用 `sdk.ui.*`。另注：宿主 `.ao-page .page-header { margin-bottom: 0 }` 会让 `PageHeader` 紧贴后续 `Section`，故给首块 Section 补 `margin-top: 18px`。

打包结果：`dist/addons/image-to-svg-0.1.0-linux-amd64.zip`（不提交，构建产生）。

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
  "stream": true,
  "stream_options": { "include_usage": true }
}
```

- `model` 从 `GET /v1/models` 里筛 `unlimited-svg-*`，没有模型源时回退 `unlimited-svg-q5_k_m`。
- 图片先在浏览器里按 2048×2048 灰底 pad，再转 PNG data URL；不把原图传到别处。
- 用 `stream: true` 读 SSE `delta.content`，累积文本用 `/<svg\b[\s\S]*?<\/svg>/i` 提取完整 SVG；
  最终 chunk 的 `usage` 被记录到结果卡片，端上拼 `data:image/svg+xml;charset=utf-8,...` 预览。
- 同一张图的多次结果按 `T1`、`T2`… 递增保存；批量生成按图片顺序串行执行，可取消。

### 工作区与历史（双 tab）

- **职责分离**：`工作区` 只放本次会话上传的图片和本批次结果，不持久化；`历史` 是独立 tab，
  只存已完成的生成结果，刷新页面后恢复。这样刷新不会把旧图片塞回工作区、点「批量生成」也不会
  把历史重跑一遍；「清空工作区」不动历史，历史 tab 有独立的「清空历史」和单条「删除」。
- **归档时机**：`generateOne` 每完成一条带 `<svg>` 的结果，就调用 `saveRecord` 写一条独立记录到
  IndexedDB（`unlimited-svg-image-to-svg-history`）：输入缩略图（160px JPEG）、输入尺寸、SVG 文本、
  参数、usage、耗时、时间。旧版本按 item 存的记录会在 `loadHistory` 时自动迁移为平铺记录，不丢历史。
- **卡片信息分层与按钮精简**：结果卡头部只留 `T?`、耗时、token；temperature/top_p/top_k/max_tokens、
  模型、时间等详细参数移到「详情」放大弹窗。历史卡片只保留「添加到工作区」「下载 SVG」「删除」三个
  常用按钮，不常用的「原图下载」「回放」「复制」以及和点击图片重复的「详情」按钮都收进详情页，
  避免按钮挤出卡片；点击预览图即打开详情。
- **详情弹窗四 tab**：预览 / 对比 / 源码 / 回放，可来回切换，操作按钮放在各自 tab 内部：
  - 预览：复制 SVG、下载 SVG
  - 对比：左侧原图（预处理输入）右侧生成 SVG，下载 SVG、原图下载
  - 源码：复制源码、下载源码
  - 回放：内嵌播放器，复制 SVG
- **参数提示**：`temperature` 默认 0.5；每个参数标签旁的 `ⓘ` 图标 hover/focus 显示提示气泡，
  官方 recipe 的说明并入 temperature 的提示，不再占页面右侧空间。模型下拉框限宽 240px，
  标题与简介、简介与参数区之间留出上下边距。

### 流式预览与回放

- **增量渲染**：`replay.js` 的 `LiveSvg` 移植自官方 demo 的 SAX 式构建器，只消费新到达的完整标签，
  维护元素栈，每 chunk 成本 O(新增字节)，避免大 SVG 每个 token 全量重解析卡住页面。流式期间
  在结果卡上方显示 `streaming…` 实时绘制预览和源码。
- **回放**：`replayPrefixes` 只在 `<defs>` 外的**可见图形标签**（path/rect/circle/text/use…）处切帧，
  并把完整 `<defs>` 折进第一帧，避免 Unlimited-SVG 先输出几十个渐变/`<stop>` 标签导致回放前几十步
  全白屏。最多 120 帧，播放间隔按帧数自适应（约 7 秒总时长），支持播放/暂停/重播/拖动进度/显示源码。
- **上传交互**：隐藏原生 `<input type="file">` 的「选择文件」按钮，工具栏「添加图片」和空状态虚线框
  都触发同一个隐藏 input，并保留整页拖拽；虚线框内说明文字显式 `white-space: normal` 防止溢出。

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
# 1. 前端 bundle（TypeScript）
cd addons/image-to-svg/ui
npm install
npm run typecheck
npm run build

# 2. Go 可执行文件（需要 Docker 和 LocalAI 源码）
#    LocalAI 的 module path 没有 /v5 后缀，不能直接 require v5.2.0；
#    Dockerfile 用命名构建上下文把本地 LocalAI 源码 replace 进容器。
docker build --build-context localai=/path/to/LocalAI \
  -f addons/image-to-svg/Dockerfile \
  --output type=local,dest=addons/image-to-svg/dist \
  addons/image-to-svg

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
id: image-to-svg
state: running
hasUI: true
mainPage: /app/addons/image-to-svg/convert
```

## 已验证的边界

- `manifest.json`、`zip-manifest.json`、可执行文件权限、UI 资产路径都被 LocalAI 接受。
- 页面能正常渲染，无 console/page error；上传图片后预处理完成，卡片显示 `输入 2048×2048（原图 256×256）`。
- 用路由拦截模拟 `/v1/chat/completions` 返回一个 SVG，页面能正确显示 `T1` 结果、耗时、token 数和预览；请求体里的模型、采样参数、` SVG:` 文本和 PNG data URL 都符合预期。
- 真实后端端到端（Playwright 驱动浏览器）：上传 `kmp-duckdb-logo.png` → 流式期间出现 `streaming…` 卡片并逐段绘制出 SVG（中途已 56 个元素）→ 6.5s 完成 2411 tok，出现完整 SVG 预览 → 刷新页面后历史仍在（1 个结果），无 console/page error。
- TS 迁移 + 详情四 tab 端到端（`tmp/browser/check_v4.mjs`）：模型下拉框限宽 240px，标题/简介间距 10px、简介与参数区间距 18px；工作区结果卡按钮仅 `回放/复制/下载`（无重复「详情」），历史卡片仅 `添加到工作区/下载 SVG/删除`；点击预览图打开详情，四 tab（预览/对比/源码/回放）可来回切换且各自操作按钮齐全；对比 tab 原图 2048 / SVG 1024 均正常渲染，无 console/page error。
