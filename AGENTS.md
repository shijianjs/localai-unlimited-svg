# AGENTS.md — localai-unlimited-svg

这是让 [Unlimited-SVG](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF) 在
[LocalAI](https://github.com/mudler/LocalAI) 里可用的正式项目：打通推理引擎、模型注册表、UI 插件
三层扩展点，提供 GitHub Release 二进制与注册表 URL 两种安装方式，支持中英文（中文默认走国内地址）。
不进官方后端库。每次改动都要能回答"这落在哪一层扩展能力、对最终用户有什么影响"。

## 三层边界（不要混）

| 层 | 归属目录 | 机制 | 产出 |
| --- | --- | --- | --- |
| 引擎 | `backend/` | OCI 镜像 + gRPC Backend 服务 | `grpc-server` 镜像 |
| 模型 | `models/` | gallery/library 双格式索引 | YAML 索引 + 一键切换脚本 |
| UI | `addons/` | add-on UI + `sdk.core.fetch` | 打包 zip |

- 引擎层产出的是 gRPC 服务，不是 HTTP。`llama-server`（本地 demo 用的）是 HTTP，
  不能通过 `EXTERNAL_GRPC_BACKENDS` 挂进 LocalAI。
- 模型层只声明指向哪个 backend，不碰编译；文件 URI 走 ModelScope，sha256 固定。
- `config_file` / `configFile` 必须是 YAML 映射（LocalAI 的 `GalleryModel.ConfigFile` 是 `map[string]any`），不能写成带 `\n` 的转义字符串。
- 后端 gallery 拆 meta（`unlimited-svg`，只有 capabilities）和 concrete（`unlimited-svg-cpu`，带 OCI URI）两条；library 用 `catalog.Release` 形状表达同样两条。
- 三套注册表（模型、后端、插件）均分 `cn` / `intl` 两个独立版本，不混在一起：模型 cn=ModelScope / intl=Hugging Face，后端 cn=南大 ghcr 主 URI + ghcr.io mirror / intl=ghcr.io 主 URI，插件 cn=`addons-index-cn.yaml`（artifact 经 gh-proxy）/ intl=`addons-index-intl.yaml`（直连 GitHub）；cn YAML 的注释与描述用中文、intl 用英文。生成器均支持 `--region cn|intl|both`（默认 both）。
- `scripts/apply_sources.py` 只新增/启用 `unlimited-svg-*` 源，不禁用官方源；切格式或切 cn/intl 时只替换/禁用自己上一次加的源（源 ID 不变，只换 URL）。
- UI 层不造 API：调 `/v1/chat/completions` 拿 SVG 文本，端上拼 `data:image/svg+xml`。
  不要试图让 `/v1/images/generations` 返回 SVG——服务端和 Studio UI 都硬编码了 PNG。
- UI-only add-on 也必须带可执行文件；用 LocalAI 官方 `pkg/addons/sdk/idle`，不要自己写协议。
- add-on zip 必须包含 `zip-manifest.json`（每文件 sha256 + size），否则本地文件安装报 `bad_manifest`。
- 浏览器预处理必须复刻 Pillow 的 8bpc 重采样：权重 22 位定点、水平 pass 后先量化回 8 位；只用 canvas `drawImage` 会分叉。
- UI 用原生 DOM 保留模式（已合并到 `main`）：按业务语义切目录（`settings/` `workspace/` `history-view/` `detail/` `shared/` `domain/`），不建 `css/`、`utils/`、`components/` 技术目录；组件是持有长期 DOM 节点的 class，字段持引用、命名 setter、卡片按 id 复用，禁止 `innerHTML` 拼业务标记、禁止 state→render、`render()/rebuild()` 通用刷新。
- UI 支持中英文（`shared/i18n.ts` 按 `navigator.language` 选 `zh-CN`/`en`，带语言切换按钮）；语言与区域版本 `region`（`cn`/`intl`）独立，`region` 默认中文→`cn`、英文→`intl`，可在「初始化」页用「使用国内版源」勾选框切换并持久化。所有面向用户的字符串必须走 `t()`，不硬编码单一语言。
- 样式是组件私有 sheet：每份 `.css` 经 esbuild `loader: { '.css': 'text' }` 内联，惰性建一份 `CSSStyleSheet` 并 adopt 到同一个 shadow root；静态规则进 sheet、节点只带语义 class，内联只留给运行时动态值；主题只继承宿主 `:root` 的 `--dk-*` 变量，不写 `[data-theme]`、不用 `sdk.ui`。primary 按钮前景用 `--dk-on-accent`（不是 `--dk-accent-text`）。
- React 只在 `createAddon` 的挂载桥接处出现；bundle 不得 `from 'react'` / `require()`，由构建脚本守卫。图标走 `<iconify-icon>`，尺寸只认 `font-size`。
- 语义标签名：业务区块用 `<ish-*>` 自定义元素（`shared/tags.ts` 的 `defineTags` / `defineIfMissing`，查 `customElements.get` 已注册就跳过，重复 import 安全），便于 F12 一目了然地 debug。它们是 light-DOM 语义容器，整页仍只在一个 shadow root 里装样式；自定义元素默认 `display: inline`，故 `base.css` 给所有 `ish-*` 标签补了 `display: block` 兜底，具体布局仍由 `.ish-*` 类规则覆盖。

## 补丁事实（已验证，别重新踩）

- 模型要求 llama.cpp `ce94c097bc2e6d8023728ce9f85de8247264d8b7` + 仓内 patch。
- LocalAI 的 llama-cpp 后端 pin 在 `467be7e230bcba3ba9464fd6b3e594b3c6ed1beb`，
  构建时下载源码到 `llama.cpp/`，再按文件名顺序 `patch -p1` 应用 `patches/*.patch`。
- 原始 patch 在 LocalAI pin 上 dry-run：8 个文件里 7 个可套用（带 offset/fuzz），
  只有 `mtmd-model.cpp` 的第二个 hunk 失败（`max_tiles` 断言变严 +
  `warmup_image_size` 赋值位置改变）。适配版放在 `backend/patches/`，命名要排在
  LocalAI 自带补丁之后（如 `0200-unlimited-svg.patch`）。
- LocalAI 自带的 69 个补丁里只有 `0115-sophon.patch` 碰 mtmd，与本补丁不冲突。
- 预处理必须 pad 到 2048×2048 灰底（本地 demo 实测：原图直传 2001 字符缺细节，
  pad 后 4308 字符全对）。这部分在 UI add-on 里做，用 PIL 等价的 JS canvas 实现时注意
  重采样核要一致（BICUBIC），否则贪心解码会分叉。

## 本地参考

- 已跑通的 demo：`S:\workspace\software\unlimited-svg-local`
  - `tools/llama/bin/llama-server.exe`：patched 二进制（Windows，CUDA 13.5，sm_86）
  - `tools/llama/patch/llama.cpp-unlimited-svg.patch`：原始补丁
  - `llama_backend.py`：图片 data URL + ` SVG:` + `/v1/chat/completions` 的调用范例
- 国内索引项目：`S:\workspace\github\shijianjs\localai-cn-sources`
  - 复用它的 ModelScope sha256 查询、gallery/library 双格式生成脚本

## 约定

- 不提交二进制产物（镜像、zip、模型权重、编译中间目录）。
- 补丁文件保留原始出处注释；适配 LocalAI pin 的改动单独说明原因。
- 每次验证记录写到 `docs/`，写清楚"验证了什么、结论是什么、下一步是什么"。
