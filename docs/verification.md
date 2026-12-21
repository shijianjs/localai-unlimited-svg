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
- `tests/test_registry.py` 7 项结构测试全部通过。
- 模型源已实际挂载到本地 LocalAI（`--no-backends`）：`GET /models/galleries` 出现 `Unlimited-SVG models`，`GET /models/available` 列出 `unlimited-svg-q4_k_m / q5_k_m / q8_0`，条目 `backend=unlimited-svg`、两份 GGUF 的 ModelScope URI 与 sha256 均正确。后端源暂未注册（等镜像/可执行文件）。

## SVG 工作台 add-on（2026-12-21）

- `manifest.json`、`zip-manifest.json`、Linux/amd64 可执行文件（0755）、UI 资产被打包进 zip，经 `/api/addons/files` 上传、host-grants preview/install、`/api/addons/apps/svg-workbench/start` 安装成功。
- 首次上传报 `400 bad_manifest: The zip has no usable zip-manifest.json`；补上每文件 sha256/size 的 `zip-manifest.json` 后通过。
- 登录关闭时上传路由报 `403 lockedReason=no_auth`；临时用 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true` 重启后安装，安装完已恢复原配置。
- 宿主返回：`state=running`、`hasUI=true`、`mainPage=/app/addons/svg-workbench/workbench`。
- 浏览器（Playwright + 本机 Chrome）打开页面：渲染正常，无 console/page error；上传 1400×1000 截图后卡片显示 `输入 2048×1463`。
- 路由拦截模拟 `/v1/chat/completions` 返回一个 `<svg>`：页面显示 `T1`、耗时、token 数和预览；请求体捕获到 `model=unlimited-svg-q5_k_m`、`temperature=0`、`top_p=0.95`、`top_k=64`、`max_tokens=16384`、`stream=false`、文本 ` SVG:`、PNG data URL。
- **预处理一致性**：初版用 float 中间结果 + 浮点权重，与 PIL 输出 max diff 27；按 Pillow 8bpc 路径改为 22 位定点权重、水平 pass 后量化 8 位，复测合成 1400×1000 测试图和真实截图输入均为 **max diff 0 / 0 个差异像素**。
- add-on 已在真实后端接通后保持 `running`，无需重新安装。

## patched gRPC 后端编译（2026-12-21）

- Docker builder 镜像 `localai-unlimited-svg:builder` 成功编译 `grpc-server`：
  `[100%] Built target grpc-server`，产出 `grpc-server`（wrapper，347 B）、`grpc-server.bin`（7.3 MB）和 `libggml*.so* / libllama*.so* / libmtmd.so*`。
- 编译链踩坑与修复：
  - 容器里 `git fetch` GitHub 多次 TLS 中断 → 宿主机预下载 pinned tarball 到 `backend/cache/`，构建上下文复用，脚本先 `tar -tzf` 校验再用。
  - Ubuntu 24.04 的 `libprotobuf-dev` 不提供 CMake config → `find_package(Protobuf REQUIRED)` 并手动补 `protobuf::libprotobuf` imported target。
  - `grpc_cpp_plugin` 缺失 → 安装 `protobuf-compiler-grpc`；JPEG 缺失 → 安装 `libjpeg-dev`。
  - 本地 AI master 的 `grpc-server.cpp` 有 `std::optional::empty()` 笔误 → 改为 `!has_value()`。
  - 安装路径误写 `build/bin/...`（脚本已 `cd build`）→ 改为从 `bin/` 复制，并生成设置 `LD_LIBRARY_PATH` 的 wrapper。
- 最终镜像 `localai-unlimited-svg:cpu` 构建成功；runtime stage 安装 `libgrpc++1.51t64 / libprotobuf32t64 / libgrpc29t64 / libjpeg-turbo8 / libcares2 / libre2-10 / libabsl20220623t64 / libgomp1 / libssl3t64`，复制整个 `backend/dist/`，`/grpc-server` 转发到 wrapper。`ldd` 无 `not found`，`/grpc-server --help` 正常返回用法。

## 模型文件与本地挂载（2026-12-21）

- 从 ModelScope 下载 `Unlimited-SVG-Q5_K_M.gguf`（2,219,057,440 B）与 `mmproj-Unlimited-SVG-Q8_0.gguf`（501,918,336 B），sha256 与 `models/generate.py` 中登记值完全一致：
  - `9f0fac8babd1f08ef6fec50e78f5d7d3d1dbc40f2f38f2de2a354eab5d20cfd9`
  - `e9f8ea91c5efd8a3c9c966632ecb167ad9c3243fa2abb339e56b219a90390253`
- 本地 compose 挂载 `backend/dist` → `/opt/unlimited-svg:ro`，并设置 `EXTERNAL_GRPC_BACKENDS=unlimited-svg:/opt/unlimited-svg/grpc-server`。
- 直接挂载 builder 产物时 LocalAI 容器缺 `libgrpc++.so.1.51` 等系统库，报 `exit code 127`。已把 runtime 镜像里的 grpc/protobuf/absl 等 `.so` 一并放进 `backend/dist/`，`ldd` 全部解析成功。最终 OCI 镜像不受影响（runtime stage 已自带这些包）。
- 模型配置必须放在 `MODEL_PATH`（`/models`）内，且路径相对该目录；LocalAI 拒绝 `/mnt/models/...` 这类绝对路径（`invalid file path`）。本地用软链接指向 `/mnt/models/Unlimited-SVG/`，配置见 `docs/examples/unlimited-svg-q5_k_m.yaml`。
- `/v1/models` 已列出 `unlimited-svg-q5_k_m`。

## 真实图生 SVG 端到端（2026-12-21）

- 第一次真实请求报 `Failed to tokenize prompt`。debug 日志定位到根因：
  `mtmd_tokenize: error: number of media markers in text (0) does not match number of bitmaps (1)`。
  LocalAI 默认模板没有插入 `<image>` 标记，尽管图片已正确送到后端（`[PREDICT] Processing image`）。
- 修复：模型配置加 `template.use_tokenizer_template: true`，让 GGUF 自带的 `deepseek-ocr` 模板生成媒体标记。`models/generate.py` 的 gallery/library `config_file` 同步补该字段，测试同步断言。
- 修复后完整通过 `scripts/verify_e2e.py`：
  - 输入 `kmp-duckdb-logo.png`，浏览器/PIL 预处理成 2048×2048 灰底 pad 图
  - `POST /v1/chat/completions` → HTTP 200，68.1s
  - `prompt_tokens=1061`、`completion_tokens=2759`、`total_tokens=3820`
  - 输出 8240 字符，提取出完整 `<svg>...</svg>`，保存到 `docs/verification-output/kmp-duckdb-logo.svg`
  - XML 解析通过：`viewBox="0 0 1024 1024"`，97 个元素
- 结论：三层扩展点（gRPC 后端、模型注册表、add-on UI）全部在本地真实跑通，不再依赖模拟请求。
