# 验证记录

## 补丁可移植性（2026-12-21）

**方法**：下载 llama.cpp `ce94c09`（模型要求）与 `467be7e`（LocalAI pin）的源码 tarball，用 GNU `patch --dry-run` 测试模型仓提供的 `llama.cpp-unlimited-svg.patch`。

| 目标 | 结果 |
| --- | --- |
| `ce94c09`（原始基线） | 8 个文件全部干净命中 |
| `467be7e`（LocalAI pin）默认 fuzz | 7 个文件带 offset/fuzz 命中；`mtmd-model.cpp` hunk #2 失败 |
| `467be7e` 加 `--fuzz=3` | 表面全中，**语义错误**：hunk #2 落进 `CHATTERBOX` 音频分支 |

第二条是危险假阳性：patch 看似成功，但代码落在错误的 projector 分支，能编译却不起作用。

**结论**：补丁可移植，但必须手工适配 `mtmd-model.cpp`。

**适配**：`backend/patches/` 拆成两个文件：
- `0200-...clean.patch`：原补丁的 7 个干净文件
- `0201-...localai-pin.patch`：手工适配的 `mtmd-model.cpp`，两个 hunk：
  1. projector 别名 `unlimitedsvg → deepseekocr`
  2. 在 `DEEPSEEKOCR` 分支读 `KEY_PREPROC_IMAGE_SIZE` 并设置 `warmup_image_size`

**验证**：两个补丁顺序套用到干净的 `467be7e` 后：
- `proj_type == "unlimitedsvg"` 出现在 151 行（正确）
- `image_size` 读取出现在 1309 行，属于 `DEEPSEEKOCR` 分支（正确）
- `CHATTERBOX` 分支保持原样（无污染）

## 其他已验证事实

- LocalAI 自带 69 个 llama.cpp 补丁中，只有 `0115-sophon.patch` 碰 mtmd 目录，与本补丁不冲突。
- LocalAI 的 `grpc-server.cpp` 支持 `mmproj` 请求字段和 `use_jinja`，理论上能承载图生 SVG 的调用形态。
- 本地 demo 的 `llama-server` 是 HTTP 服务，不能通过 `EXTERNAL_GRPC_BACKENDS` 挂载；必须编成 gRPC 后端。
- `/v1/images/generations` 的服务端和 Studio UI 都硬编码 PNG，SVG 不能走这条链路；走 `chat/completions` 取文本后端上拼 `data:image/svg+xml` 是可行路径。

## 注册表层（2026-12-21）

- `models/generate.py` 初版把 `config_file` 写成转义字符串，会被 LocalAI 的 `map[string]any` 解析拒绝；已改为 YAML 映射，并补 `options: ["use_jinja:true"]`。
- `backends/generate.py` 生成 meta + concrete 两条后端：meta 只做 `unlimited-svg → unlimited-svg-cpu` 能力映射；concrete 指向 `latest-*` OCI 镜像。library 版本标 `mutable: true`，不伪造 digest。
- `scripts/apply_sources.py --dry-run` 已在本地 `http://localhost:6547` 验证：自动识别为 gallery，计划新增 model/backend 两个源；未实际改动实例。
- `tests/test_registry.py` 7 项结构测试全部通过；尚未做重启后的 gallery 加载验证，因为镜像和 add-on 还没就位。

## SVG 工作台 add-on（2026-12-21）

- `manifest.json`、`zip-manifest.json`、Linux/amd64 可执行文件（0755）、UI 资产被打包进 zip，经 `/api/addons/files` 上传、host-grants preview/install、`/api/addons/apps/svg-workbench/start` 安装成功。
- 首次上传报 `400 bad_manifest: The zip has no usable zip-manifest.json`；补上每文件 sha256/size 的 `zip-manifest.json` 后通过。
- 登录关闭时上传路由报 `403 lockedReason=no_auth`；临时用 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true` 重启后安装，安装完已恢复原配置。
- 宿主返回：`state=running`、`hasUI=true`、`mainPage=/app/addons/svg-workbench/workbench`。
- 浏览器（Playwright + 本机 Chrome）打开页面：渲染正常，无 console/page error；上传 1400×1000 截图后卡片显示 `输入 2048×1463`。
- 路由拦截模拟 `/v1/chat/completions` 返回一个 `<svg>`：页面显示 `T1`、耗时、token 数和预览；请求体捕获到 `model=unlimited-svg-q5_k_m`、`temperature=0`、`top_p=0.95`、`top_k=64`、`max_tokens=16384`、`stream=false`、文本 ` SVG:`、PNG data URL。
- **预处理一致性**：初版用 float 中间结果 + 浮点权重，与 PIL 输出 max diff 27；按 Pillow 8bpc 路径改为 22 位定点权重、水平 pass 后量化 8 位，复测合成 1400×1000 测试图和真实截图输入均为 **max diff 0 / 0 个差异像素**。
- 真实推理端到端仍未验证：需要 patched gRPC 后端和模型文件挂进 LocalAI。
