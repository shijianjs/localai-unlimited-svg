# UI 层：图片转 SVG add-on

这一层验证 LocalAI 的 add-on UI 扩展点：插件页面不新增后端 API，直接用宿主提供的 `sdk.core.fetch` 调同源核心路由 `/v1/chat/completions`，拿到 SVG 文本后在浏览器里渲染。

## 产物

```text
addons/image-to-svg/
  manifest.json                 add-on 清单（UI page: convert，无 ui.css）
  main.go                       LocalAI 官方 idle 运行时
  Dockerfile                    构建 linux/amd64 可执行文件
  ui/src/index.ts               入口：createAddon 桥接 + App 控制器（状态/业务/装配）
  ui/src/types.ts               共享领域类型（Settings / Attempt / HistoryRecord / WorkItem…）
  ui/src/domain/                纯 TS 领域模块（与 DOM 框架无关，直接沿用）
    prepare-image.ts            与 PIL 逐像素一致的 2048² 灰底预处理
    svg.ts                      SVG 提取、data URL、复制、下载
    history.ts                  IndexedDB 归档（每条为一条已完成 attempt，独立于工作区）
    replay.ts                   LiveSvg 增量渲染器 + 按可见图形派生回放帧
  ui/src/shared/                共享基础设施
    dom.ts                      el() / iconify 图标 / setText 等原生 DOM helper
    tags.ts                     <ish-*> 语义标签定义 + defineIfMissing 注册
    sheet.ts                    CSSStyleSheet 惰性构造 + adoptedStyleSheets 装配
    base.css                    主题令牌继承 + 自绘标准控件样式 + ish-* 标签 display 兜底
  ui/src/settings/              参数区（模型选择 + 4 个采样参数 + hover 提示）
  ui/src/workspace/             工作区（工具条 + 卡片网格 + 单卡/尝试卡/实时流式卡）
  ui/src/history-view/          历史区（工具条 + 归档卡片）
  ui/src/detail/                详情弹窗（四 tab + 回放播放器）
  ui/tsconfig.json              TypeScript 严格模式配置（noEmit）
  ui/sdk.d.ts                   宿主 SDK 类型声明（仅桥接所需：React / core.fetch / notify）
```

### 原生组件版：TS + 保留模式 + shadow root

本分支（`feat/native-dom-ui`）刻意**不使用宿主的 `sdk.ui` 组件库**，改用 TypeScript 原生 DOM 的保留模式实现，与宿主 UI 解耦（只继承 `--dk-*` 主题自定义属性）。原因：`sdk.ui` 是宿主沙箱白名单能力而非公共组件库，随宿主版本走；实测中 `sdk.ui.Modal` 宽度写死 720px、portal 到 `document.body` 脱离作用域、`.ao-page .page-header` 边距冲突等，都要靠绕过或补丁处理，宿主任何改动都会击穿页面。

- **React 只在接口处**：`createAddon(sdk)` 返回一个极薄的 React 函数组件，仅用 `sdk.React.useRef` / `useEffect` 创建挂载点并 `attachShadow({ mode: 'open' })`，装入 `App` 后由 `dispose()` 卸载。页面内部零 React、零 `sdk.ui`。
- **保留模式**：每个业务区块是一个持有长期 DOM 节点的 class（字段持引用、命名 setter、局部更新），不重建子树、不用 `innerHTML` 拼业务标记、不做 state→render。卡片按 id 用 `Map` 复用，`setAttempt` / `setRecord` 对同一对象引用短路，流式 tick 不触发已完成卡片的 DOM 重建。
- **样式隔离**：每份组件 `.css` 由 esbuild 以 `loader: { '.css': 'text' }` 内联进 bundle，惰性构造成一份 `CSSStyleSheet`，一次性 `adopt` 进 shadow root（`manifest.ui.css` 已移除，宿主不再注入 scoped `<style>`）。主题靠 `:root` 上继承的 `--dk-*` 变量穿过 shadow 边界，不写 `[data-theme]`。
- **语义标签名**：业务区块用 `<ish-*>` 自定义元素（`ish-app` / `ish-header` / `ish-settings` / `ish-tabs` / `ish-toolbar` / `ish-workspace` / `ish-grid` / `ish-card` / `ish-attempt` / `ish-live-card` / `ish-history` / `ish-history-card` / `ish-detail` / `ish-replay`），F12 里结构一目了然、便于 debug。注册用 `shared/tags.ts` 的 `defineIfMissing`（查 `customElements.get`，已注册就跳过，同 ktjs-dom-kit 的 `DefineIfMissing.kt`，重复 import 安全）。这些是 light-DOM 语义容器，整页仍只在一个 shadow root 里装配样式；自定义元素默认 `display: inline`，故 `base.css` 给 `ish-*` 补 `display: block` 兜底，具体布局交给 `.ish-*` 类规则。
- **图标**：`<iconify-icon>`（side-effect import 注册，在线版按 `font-size` 定尺寸），与宿主前端解耦。全方位使用：主 tab（工作区/历史）、详情四 tab（预览/对比/源码/回放）、工具条与卡片操作按钮（添加图片/批量生成/取消/清空/复制/下载/原图下载/添加到工作区/删除/重播/播放暂停等）、刷新按钮都带语义图标；参数提示与简介/生成参数区说明改为 hover 悬浮 `infoTip`（`lucide:info`），气泡向下展开避免页头裁剪。
- **按钮分组防换行**：每组并排操作里第一个主按钮保留文字，其余副按钮收成纯图标（`shared/dom.ts` 的 `iconButton`，`ish-btn--icon` 28×28），鼠标悬浮由原生 `title` + `aria-label` 给出说明；`.ish-card-info .ish-actions` / `.ish-attempt-actions` 设 `flex-wrap: nowrap`，窄卡片下也不再折行。详情弹窗宽 1280px 不换行，按钮保留文字并补 `title`。
- **类型检查**：`npm run typecheck` 用 `tsc --noEmit`；`npm run build` 用 esbuild 编译 `index.ts` 并守卫 bundle 不含 `from 'react'` / `require()`。

**关于 `ui/sdk.d.ts`**：它不是上游发布的官方类型包，而是本插件按 `SDK_VERSION = 2` 自维护的一份类型声明，仅覆盖桥接需要的 `sdk.React` / `sdk.core.fetch` / `sdk.notify`，用于 `npm run typecheck`。上游 `core/http/react-ui` 为纯 JS/JSX，未随包提供 `.d.ts`。若上游升级 SDK，需同步核对这一份声明。

打包结果：`dist/addons/image-to-svg-0.1.1-linux-amd64.zip`（不提交，构建产生）。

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
  避免按钮挤出卡片；点击预览图即打开详情。每组按钮仅首按钮带文字、其余纯图标 + `title` 悬浮说明，
  保证窄卡片下操作行不折行。
- **详情弹窗四 tab**：预览 / 对比 / 源码 / 回放，可来回切换，操作按钮放在各自 tab 内部：
  - 预览：复制 SVG、下载 SVG
  - 对比：左侧原图（预处理输入）右侧生成 SVG，下载 SVG、原图下载
  - 源码：复制源码、下载源码
  - 回放：内嵌播放器，复制 SVG
- **参数提示与压缩排版**：`temperature` 默认 0.5；页头简介与「生成参数」区标题压成简短一行，
  详细说明（预处理 recipe、批量与归档说明、采样参数说明）收进各自 `infoTip` 的 hover/focus 悬浮气泡，
  避免文字被截断或挤占版面。每个参数标签旁的 `infoTip`（`lucide:info`）hover/focus 显示提示气泡，
  官方 recipe 的说明并入 temperature 的提示。气泡向下展开（`top: calc(100% + 8px)`），页头处不被裁剪；
  模型下拉框限宽 240px，标题与简介、简介与参数区之间留出上下边距。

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
- 原生组件版端到端（`tmp/browser/check_native.mjs`，generation 16）：shadow root 存在、`adoptedStyleSheets` 5 份、iconify 在线图标全部加载、primary 按钮前景 `--dk-on-accent` 白字可见；真实 GPU 生成完成（T1，4642 chars data URL）；详情弹窗 1280×824、关闭按钮距右 18px、对比两栏 592×592、源码 2421 chars、回放 47 帧正常播放、Escape 关闭；历史 1 条带缩略图；`errors: []`。
- 语义标签名（generation 17）：14 个 `<ish-*>` 标签全部注册，F12 树 `<ish-app>` 下按 `<ish-header>` / `<ish-settings>` / `<ish-tabs>` / `<ish-workspace>` / `<ish-history>` / `<ish-detail>` 分层整齐；`check_native.mjs` 全流程复测通过（真实 GPU 生成、对比两栏 592×592、回放 56 帧、Escape 关闭、历史 1 条），`errors: []`。
- 全方位 iconify + 压缩排版（generation 19）：26 个 `<iconify-icon>` 全部加载（含主 tab、详情四 tab、工具条、卡片操作、参数与简介 infoTip），6 个 `infoTip` 悬浮气泡向下展开无裁剪；页头简介行高 20px、「生成参数」标题行高 23px（均为单行）；`check_native.mjs` 真实 GPU 生成 + 详情四 tab + 回放 120 帧 + Escape 关闭 + 历史 1 条全流程通过，`errors: []`。

## 中英双语 + 初始化页 + Release 安装（2026-12-23，generation 22）

- 语言与版本：`shared/i18n.ts` 按 `navigator.language` 与 `localStorage` 选 `zh`/`en`，页头语言按钮切换并 reload（历史在 IndexedDB 保留）；所有面向用户字符串（含 `domain/` 报错与迁移元数据）走 `t()`。区域版本 `region`（`cn`/`intl`）独立于语言并可单独持久化，默认中文→`cn`、英文→`intl`；「初始化」页的「使用国内版源」勾选框切换并原地更新链接与一键初始化目标。三套注册表均分 cn/intl 两版：模型 cn=ModelScope / intl=Hugging Face，后端 cn=南大 `ghcr.nju.edu.cn` 主 URI + `ghcr.io` mirror / intl=`ghcr.io` 主 URI，插件 cn=`addons-index-cn.yaml`（artifact 经 `gh-proxy.com`）/ intl=`addons-index-intl.yaml`（直连 GitHub）。
- 初始化页：第三个主 tab「初始化」（`<ish-setup>`，第 15 个语义标签，`sheet.ts` 现为 6 份 CSS sheet），通过 `sdk.core.fetch('/api/library/sources')` 读取并展示 `unlimited-svg-*` 源状态；「一键初始化」调用 `domain/sources.ts`（`apply_sources.py` 的前端移植）注册模型与后端索引，提示重启 LocalAI；提供插件注册表 URL 与 Release 链接。
- 默认安装改为 Release 二进制（`image-to-svg-<version>-linux-amd64.zip`）或把 `releases/latest/download/addons-index-cn.yaml`（国外 `addons-index-intl.yaml`）注册为 `addon` library source 后从目录安装；`.github/workflows/addon.yml` 在 `v*` tag 时自动打包并发布，不再要求用户本地搭环境构建。
- 验证：`npm run typecheck` + `npm run build` 通过；Playwright `check_setup_i18n.mjs` 全绿（中英切换、Setup 页刷新读到 10 个源、2 条已启用、区域链接正确、32 图标、6 sheet、`errors: []`）。
