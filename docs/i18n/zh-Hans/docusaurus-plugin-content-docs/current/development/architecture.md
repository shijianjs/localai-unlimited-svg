---
sidebar_position: 2
title: 三层架构
---

# 三层架构

每次改动都要能回答：**它落在哪一层、对最终用户有什么影响**。不要随意跨层。

| 层 | 目录 | 机制 | 产出 |
| --- | --- | --- | --- |
| 引擎 | `backend/` | OCI 镜像 + gRPC Backend 服务 | `grpc-server` 镜像 |
| 模型 | `models/`、`backends/` | gallery + library 双格式索引 | YAML 索引 + `apply_sources.py` |
| UI | `addons/` | add-on UI + `sdk.core.fetch` | 打包 zip + `addons-index-cn/intl.yaml` |

## 引擎层

产出的是 **gRPC** 服务，不是 HTTP。本地 demo 用的 `llama-server` 是 HTTP，无法通过 `EXTERNAL_GRPC_BACKENDS` 挂进 LocalAI。

LocalAI 的 OCI 后端安装器把镜像根解压到 `/backends/<name>/`，并要求 flat 布局：`/run.sh`、`/grpc-server.bin` 以及所有非 glibc 核心 `.so` 都在根目录。`backend/run.sh` 设置 `LD_LIBRARY_PATH` 后 exec `grpc-server.bin --addr <addr>`。

后端 gallery 拆成 **meta** 条目（`unlimited-svg`，只有 capabilities）和 **concrete** 条目（`unlimited-svg-cpu`、`unlimited-svg-cuda12`，各带 OCI URI）。主 URI 走 `ghcr.nju.edu.cn`，`ghcr.io` 作 mirror。镜像标签刻意避开 `amd` 子串（`latest-cpu`、`latest-gpu-nvidia-cuda-12`），因为 LocalAI 的 capability 匹配会把 `name + uri` 转小写，把 `amd` 当成 AMD-only。

## 模型层

只声明指向哪个 backend，不碰编译。文件 URI 走 ModelScope，按 sha256 固定。`config_file` / `configFile` 必须是 YAML 映射（`GalleryModel.ConfigFile` 是 `map[string]any`），不能写成转义字符串。

模型配置必须设 `template.use_tokenizer_template: true`，否则 `mtmd_tokenize` 报 `number of media markers in text (0) does not match number of bitmaps (1)`。示例见 `docs/examples/unlimited-svg-q5_k_m.yaml`。

`scripts/apply_sources.py` 只新增/启用 `unlimited-svg-*` 源，不禁用官方源。

## UI 层

不造 API：调 `/v1/chat/completions`（`stream: true`），在本地拼 `data:image/svg+xml`。**不要**试图让 `/v1/images/generations` 返回 SVG——服务端和 Studio UI 都硬编码了 PNG。

UI-only 插件也必须带可执行文件，用 LocalAI 官方 `pkg/addons/sdk/idle`。zip 必须含 `zip-manifest.json`（每文件 sha256 + size），否则本地文件安装报 `bad_manifest`。

UI 是 TypeScript + 单 shadow root 内的原生保留模式 DOM：

- 按业务语义切目录（`settings/`、`workspace/`、`history-view/`、`detail/`、`setup/`、`shared/`、`domain/`），不建 `css/`、`utils/` 技术目录；
- 组件是持有长期 DOM 节点的 class，字段持引用、命名 setter、卡片按 id 复用；禁止 `innerHTML` 拼业务标记、禁止 state→render、`render()/rebuild()` 通用刷新；
- 每份 `.css` 经 esbuild 内联为文本，惰性建一份 `CSSStyleSheet` 并 adopt 到同一个 shadow root；静态规则进 sheet，内联只留给运行时动态值；主题只继承 `:root` 的 `--dk-*`，primary 按钮前景用 `--dk-on-accent`；
- React 只在 `createAddon` 挂载桥接处出现；页面不消费 `sdk.ui`；
- 语义标签 `<ish-*>` 经 `defineIfMissing` 幂等注册，便于 F12 查看；它们是 light-DOM 容器，样式仍集中在同一个 shadow root；
- 图标用 `<iconify-icon>`，尺寸只认 `font-size`。

## 注册表发布契约

插件索引（`addons-index-cn.yaml` / `addons-index-intl.yaml`）是按 zip 的 SHA256（`digest`）固定的 `catalog.Release` YAML block list，含 `artifact`、`os`、`arch`、`version`、`channel` 与本地化 `ui` 字段。国内版 artifact 经 gh-proxy.com 代理，国外版直连 GitHub。插件条目不能带 backend-only 的 `urls` 字段。把索引 URL 注册为 `addon` library source 后从目录安装即可——见[构建与发版](./build-and-release.md)。
