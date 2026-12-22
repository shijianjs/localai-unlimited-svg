<div align="center">
  <img src="assets/logo.svg" alt="localai-unlimited-svg" width="120" />
</div>

# localai-unlimited-svg

一个**探索性项目**：用 [Unlimited-SVG](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF)
这个案例，把 LocalAI 的三层扩展点各走一遍，看清楚各自的边界和成本。

> 这不是一个"生产就绪的 SVG 生成服务"，也不打算进 LocalAI 官方后端库。
> 目标是试水：引擎能不能编译、模型怎么声明、UI 插件能补到什么程度。

## 三层扩展点

| 层 | 本仓库产物 | LocalAI 机制 | 状态 |
| --- | --- | --- | --- |
| 推理引擎 | patched llama.cpp `grpc-server` 的 OCI 镜像 | 后端 gallery（可用→安装）/ `EXTERNAL_GRPC_BACKENDS` | CPU/GPU 双镜像由 GitHub CI 构建发布到 ghcr.io；镜像根为 flat 的 `run.sh` 布局，可从后端列表直接安装进「已安装」并真实推理；主 URI 走南大镜像 `ghcr.nju.edu.cn`，`ghcr.io` 作 mirror |
| 模型注册表 | gallery + library 双格式的模型/后端条目 | `/api/library/sources` | 已生成，模型源与后端源均已加载，模型可调用 |
| UI 插件（图片转 SVG） | `image-to-svg` add-on（工作区/历史双 tab、传图、调参、批量、流式预览、回放、原图对比/源码/原图下载/添加到工作区） | add-on UI + `sdk.core.fetch` | 已安装并跑通；真实后端已接通，刷新不丢历史 |

## 为什么需要补丁

Unlimited-SVG 的 mmproj 是 `unlimitedsvg` projector 类型，上游 llama.cpp 尚未合并支持
（PR [#33436](https://github.com/ggml-org/llama.cpp/pull/33436) 仍 open），未打补丁的构建会报
`unknown projector type: unlimitedsvg`。模型仓提供的 `llama.cpp-unlimited-svg.patch`
只改 8 个文件、约 140 行，核心是把 projector 映射到 deepseekocr 图并关掉 tiling。

补丁针对 llama.cpp `ce94c09`，而 LocalAI 的 llama-cpp 后端 pin 在 `467be7e`。
实测 `patch --dry-run`：8 个文件里 7 个可直接套用（带偏移/fuzz），
只有 `mtmd-model.cpp` 一个 hunk 需要手工适配。适配版见 `backend/patches/`。

## 目录结构

```
backend/        Dockerfile + 适配补丁：编译 patched grpc-server，打 OCI 镜像
models/         模型注册表生成脚本与产物（gallery/library 双格式）
addons/         图片转 SVG add-on：manifest + UI 源码 + 打包脚本
scripts/        构建、安装、验证脚本
docs/           探索过程中的验证记录与结论
```

## 快速开始

生成并校验注册表：

```bash
python models/generate.py
python backends/generate.py
python -m unittest discover -s tests -v
```

挂到运行中的 LocalAI（默认只新增源，不动官方源）：

```bash
python scripts/apply_sources.py --url http://localhost:6547 --dry-run
python scripts/apply_sources.py --url http://localhost:6547
# 重启 LocalAI 后才会出现在 gallery
```

详细格式说明、library 模式和 `EXTERNAL_GRPC_BACKENDS` 模式见 `docs/registry.md`。
后端编译方式见 `backend/README.md`。

### 从后端列表直接安装（不用本地编译）

注册后端源并重启后，在 LocalAI 的「管理 → 模型与运行 → 后端 → 可用」里点安装
`unlimited-svg-cuda12`（NVIDIA）或 `unlimited-svg-cpu`，即可进入「已安装」列表：

- 镜像由 `.github/workflows/backend.yml` 用 GitHub CI 构建发布（CPU + CUDA 12 两个标签）。
- 主 URI 是南京大学 ghcr 镜像 `ghcr.nju.edu.cn`（容器内可达、3–6 MB/s、无需 token），
  `ghcr.io` 作为回退 mirror；国内网络不需要直连 ghcr.io。
- 镜像根是 flat 布局（`/run.sh` + `/grpc-server.bin` + 所有 `.so`），符合 LocalAI OCI 后端契约；
  之前只有 `/grpc-server` + `/opt/unlimited-svg` 的容器布局会报 `run file not found`。
- 装了 OCI 后端后可以去掉 `EXTERNAL_GRPC_BACKENDS`；它优先于 gallery URI，留着会盖掉已安装后端。

构建并安装「图片转 SVG」add-on：

```bash
bash scripts/build_addon.sh          # UI bundle + Go 可执行文件 + zip
python scripts/install_addon.py --url http://localhost:6547
# 打开 http://localhost:6547/app/addons/image-to-svg/convert
```

add-on 的设计、请求形态、图像预处理和已验证边界见 `docs/addon.md`。

插件特性：

- **工作区 / 历史双 tab**：工作区只放本次会话的图片，不持久化；完成的 SVG 自动归档到独立的「历史」tab（IndexedDB），刷新不丢，也不会被「批量生成」重跑。「清空工作区」不动历史。
- **参数提示**：`temperature` 默认 0.5，每个参数旁的 `ⓘ` 悬停显示说明；详情弹窗集中展示完整采样参数、模型、token 与时间。
- **流式预览**：`/v1/chat/completions` 用 `stream: true`，增量 SVG 采用官方 demo 的 SAX 式构建器逐段绘制（O(新增字节)），不每个 chunk 全量重解析。
- **生成回放**：从保存的 SVG 文本按可见图形标签派生帧序列（跳过 `<defs>` 避免开头白屏），可播放/暂停/拖动进度查看绘制过程，无需额外存帧。
- **上传交互**：隐藏原生「选择文件」按钮，工具栏按钮与空状态虚线框都可点选或拖拽图片。
- **官方布局**：去掉自造白卡片，复用宿主的 `.page` 背景与宽度，模型选择与采样参数放在同一块；模型下拉框限宽 240px，标题/简介/参数区留足边距；回放画布占满舞台不裁切，生成时宽度不闪烁。
- **卡片精简 + 详情四 tab**：历史卡片只留「添加到工作区」（隔几天用新参数重跑）、「下载 SVG」「删除」，不常用的操作收进详情页；点击预览图打开「预览 / 对比 / 源码 / 回放」四 tab，可来回切换，操作按钮放各自 tab 内（对比 tab 支持左右对比原图与 SVG 及原图下载）。
- **TypeScript + 原生组件（保留模式 + shadow root）**：UI 源码为 `.ts`，`npm run typecheck` 走 `tsc --noEmit`，esbuild 编译 `index.ts` 并把组件 CSS 以文本内联；React 只在 `createAddon` 的挂载桥接处使用，页面内部是纯原生 DOM 的保留模式组件（字段持引用、命名 setter、卡片按 id 复用、无 state→render），样式通过 `CSSStyleSheet` + `adoptedStyleSheets` 装进一个 shadow root，主题仅继承宿主的 `--dk-*` 变量，图标用 `<iconify-icon>`。与宿主 `sdk.ui` 组件库解耦，详见 [docs/addon.md](docs/addon.md)（本分支 `feat/native-dom-ui`）。

端到端验证（真实图 → 真实 patched 后端 → SVG）：

```bash
PYTHONPATH=/path/to/unlimited-svg-local \
  python scripts/verify_e2e.py \
  --url http://localhost:6547 \
  --image /path/to/input.png \
  --out output.svg
```

模型配置必须放在 LocalAI 的 `MODEL_PATH` 内，并开启 `template.use_tokenizer_template: true`，
否则 `mtmd_tokenize` 会因缺少图片标记失败。示例见 `docs/examples/unlimited-svg-q5_k_m.yaml`。
完整验证记录见 `docs/verification.md`。

## 相关链接

- 本地 demo（已跑通 patched llama-server）：`S:\workspace\software\unlimited-svg-local`
- 国内索引项目：[localai-cn-sources](https://github.com/shijianjs/localai-cn-sources)
- 模型仓：[Xylolabs/Unlimited-SVG-GGUF](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF)

## License

MIT
