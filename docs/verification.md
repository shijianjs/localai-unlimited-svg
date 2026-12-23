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

## 图片转 SVG add-on（2026-12-21）

- `manifest.json`、`zip-manifest.json`、Linux/amd64 可执行文件（0755）、UI 资产被打包进 zip，经 `/api/addons/files` 上传、host-grants preview/install、`/api/addons/apps/image-to-svg/start` 安装成功。
- 首次上传报 `400 bad_manifest: The zip has no usable zip-manifest.json`；补上每文件 sha256/size 的 `zip-manifest.json` 后通过。
- 登录关闭时上传路由报 `403 lockedReason=no_auth`；临时用 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true` 重启后安装，安装完已恢复原配置。
- 宿主返回：`state=running`、`hasUI=true`、`mainPage=/app/addons/image-to-svg/convert`。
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

## GPU 后端（2026-12-21）

- 上面那轮是 CPU-only 后端：`build-grpc-server.sh` 写死 `-DGGML_CUDA=OFF`，`backend/dist` 里没有 `libggml-cuda.so`。LocalAI 容器本身是 `latest-gpu-nvidia-cuda-12`、能看到 RTX 3080 Ti，`n_gpu_layers=99999999` 也下发了，但 CPU 后端没有 CUDA kernel，`llama.cpp` 只能回退 CPU。实测 68.1s / 2759 tokens ≈ 40 tok/s。
- 新增 `backend/Dockerfile.gpu` 与 `GGML_CUDA=ON` 构建路径：
  - 复用缓存的 `localai-unlimited-svg:builder`（cmake/protobuf/grpc/jpeg 依赖齐全），只从 LocalAI GPU 镜像 `COPY /usr/local/cuda`，避开国内拉多 GB `nvidia/cuda` devel 镜像和 `apt-get update` 的极慢速度。
  - `CUDA_ARCHITECTURES=86`（RTX 3080 Ti / sm_86），`JOBS=4`（避免 CUDA host compiler 内存爆掉）。
  - LocalAI CUDA 镜像有 `libnvidia-ml.so.1` 但没有 `nvml.h` → 加 `backend/cuda/nvml.h` 最小声明桩（NVML 只用于 bf16 品牌探测，运行时缺库时自动走默认路径）。
  - 链接 `grpc-server` 时缺 `libcuda.so` driver stub：LocalAI 镜像只有 CUDA runtime，没有 driver stub；ggml-cuda 的 VMM 路径会直接调 `cuMemCreate/cuMemMap` 强制链接 `libcuda.so`。加 `-DGGML_CUDA_NO_VMM=ON`，改用常规 `cudaMalloc` 分配，仍是完整 GPU 推理。这是关键一环，之前编译到 100% 在链接阶段失败。
- 最终 `localai-unlimited-svg:gpu` 构建成功，`libggml-cuda.so` 就位；镜像 base 复用 CPU runtime（grpc/protobuf/absl 依赖齐全）并叠加 CUDA runtime。
- 本地切换：产物提取到 `backend/dist-gpu/`，compose 把 `/opt/unlimited-svg` 挂载从 `backend/dist` 改成 `backend/dist-gpu`，`EXTERNAL_GRPC_BACKENDS` 不变。
- 验证：debug 日志显示后端以 `CUDA : ARCHS = 860 | NO_VMM = 1` 初始化，识别到 `NVIDIA GeForce RTX 3080 Ti`，模型有 `CUDA0` offload；`nvidia-smi` 显示后端进程 PID 持有 GPU 上下文，推理时利用率约 31%。
- 同一张图端到端：HTTP 200，18.1s（CPU 版含加载 68.1s），`prompt_tokens=1061 / completion_tokens=2406`，输出 6773 字符完整 SVG，XML 解析通过。产物 `docs/verification-output/kmp-duckdb-logo-gpu.svg`。CPU/GPU 两份 SVG 元素数不同（97 vs 74）属浮点实现差异，都合法。
- **注意**：18.1s 含模型从磁盘加载到显存的时间；稳定态纯生成速度需连跑多轮取平均（demo 的 CUDA llama-server 是 543 tok/s）。本地镜像 `localai-unlimited-svg:gpu` 只是试水 GPU 构建，未发布到 GHCR。

## CUDA 镜像瘦身（2026-12-22）

- 用户反馈 `localai-unlimited-svg:gpu` 达 9.7GB，而官方 llamacpp 引擎远没这么大。
- `docker history` 定位到 runtime stage 的 `COPY --from=cuda /usr/local/cuda /usr/local/cuda` 单层就 5.59GB（压缩后），
  把整棵 CUDA 目录（静态库、nvvm、头文件、cufft/cusparse/cusolver/curand/nvrtc）全打进去了。
- `ldd` 分析 `grpc-server.bin` 与 `libggml-cuda.so` 的实际 CUDA 依赖，只有三个运行库：
  `libcudart.so.12`（712KB）、`libcublas.so.12`（111MB）、`libcublasLt.so.12`（717MB），合计 ~830MB，
  且递归依赖只有 glibc。
- 修改 `backend/Dockerfile.gpu`：runtime stage 改为只 `COPY --from=cuda` 这三个 `.so.12`（BuildKit 自动解符号链接），
  并设 `LD_LIBRARY_PATH=/opt/unlimited-svg`。构建阶段仍可复制完整 `/usr/local/cuda`，不进入最终镜像。
- 结果：`localai-unlimited-svg:gpu` 从 **9.7GB → 2.27GB**，容器内部实际占用 1.2GB。
  `ldd` 无 `not found`。
- 用精简镜像作为独立 gRPC 后端（`usvg-slim-test`）挂到临时 LocalAI 实例做真实 GPU 端到端：
  HTTP 200，14.6s，`prompt_tokens=1061 / completion_tokens=2411`，输出 7043 字符完整 SVG；
  后端日志确认 `CUDA : ARCHS = 860 | NO_VMM = 1`、`CUDA0` 13 层 offload、RTX 3080 Ti。GPU 推理完全正常。

## UI 交互与历史重构（2026-12-22）

- 模型源 `unlimited-svg-models` 改用 `https://gh-proxy.com/https://raw.githubusercontent.com/...` 默认代理（国内直连 raw 常失败）；`apply_sources.py --no-backends` 应用到本地，重启后 `/models/galleries` 确认走代理、`/v1/models` 正常列出 `unlimited-svg-q5_k_m`。
- 工作区 / 历史拆分为两个 tab：工作区仅本次会话内存态、不持久化；完成的 SVG 逐条归档到 IndexedDB（`unlimited-svg-image-to-svg-history`），旧版按 item 存的记录自动迁移为平铺记录。
- `temperature` 默认 0.5；四个参数标签加 `ⓘ` hover/focus 提示气泡，官方 recipe 说明并入 temperature 提示；卡片头精简为 `T?` + 耗时 + token，完整参数移到「详情」弹窗。
- 空状态虚线框说明文字显式 `white-space: normal`（此前被 `.svgwb button{white-space:nowrap}` 覆盖导致溢出），`overflow: false`。
- 回放帧派生改为只在 `<defs>` 外可见图形标签处切帧、折入首帧白底与首个彩色图形、自适应 ~7s 播放时长；真实 SVG 从 104 帧（前几十帧白屏）降为 23 帧、首帧即含可见彩色图形、零白屏。
- Playwright 全流程验证（check_v2.mjs）10 项通过：temperature=0.5、tooltip 可见、空状态无溢出、流式绘制、历史归档 1 条、回放首帧 5 元素 / 帧 1/13、详情信息完整、刷新后工作区 0 / 历史 1、空工作区批量按钮禁用、清空工作区不影响历史，无 console/page error。

## TypeScript 迁移 + 详情四 tab + 卡片精简（2026-12-22）

- UI 源文件全部迁移为 TypeScript（`index.tsx`、`types.ts`、`history.ts`、`svg.ts`、`prepare-image.ts`、`replay.ts`），新增 `tsconfig.json`（严格模式、`jsxFactory: h`、`noEmit`）与 `sdk.d.ts`（宿主注入的 `sdk.React` / `sdk.core.fetch` / `sdk.notify` 类型）。`import type * as React from 'react'` 被 esbuild 完全擦除，`build.mjs` 入口改为 `index.tsx`，同时保留 no-React-import / no-require 守卫。`npm run typecheck`（`tsc --noEmit`）与 `npm run build` 均通过。
- 布局：模型下拉框限宽 240px（此前 `.svgwb-model-row select { max-width: none; flex: 1 }` 会撑满整行）；`.svgwb-head h1 + p { margin-top: 10px }` 与 `.svgwb-settings { margin-top: 18px }` 补回被宿主 `.ao-page .page-header { margin-bottom: 0 }` 清掉的间距。
- 卡片精简：历史卡片仅保留「添加到工作区」「下载 SVG」「删除」，移除「原图下载 / 回放 / 复制」与重复的「详情」按钮，点预览图打开详情；工作区结果卡头部移除重复「详情」按钮。
- 详情弹窗改为四 tab（预览 / 对比 / 源码 / 回放），可来回切换，操作按钮放各自 tab 内；补齐 `.svgwb-detail-tabs` / `.svgwb-detail-tab(-active)` / `.svgwb-tab-pane` / `.svgwb-tab-actions` 样式，回放舞台高度改为 `min(58vh, 520px)` 适配 tab 内布局。
- 播放验证：安装 generation 8，Playwright `check_v4.mjs` 全流程通过——模型下拉框 240px、简介上边距 10px / 参数区上边距 18px、工作区卡片按钮 `["回放","复制","下载"]`、历史卡片按钮 `["添加到工作区","下载 SVG","删除"]`、四 tab 切换与各 tab 操作按钮齐全、对比 tab 原图 2048 / SVG 1024 均渲染正常，无 console/page error；截图 `tmp/v4-home.png` / `tmp/v4-preview.png` / `tmp/v4-compare.png` / `tmp/v4-replay.png` 目视确认布局协调。

## ghcr 后端镜像发布（2026-12-22）

- 个人 `gh` token scopes 为 `gist, read:org, repo, workflow`，缺 `write:packages`；`gh auth refresh --hostname github.com -s write:packages` 需要浏览器一次性设备码确认，无法纯自动完成（等待超时）。
- 改用 `.github/workflows/backend.yml` 的内置 `GITHUB_TOKEN`（已声明 `packages: write`），`gh workflow run backend.yml --ref main` 触发 CI 发布，不依赖个人 token 权限。
- CI 修复两处 Dockerfile 问题后才全绿：
  1. `backend/Dockerfile.gpu.ci` 的 `ARG CUDA_RUNTIME` 必须声明在第一个 `FROM` 之前（BuildKit 只允许 `FROM` 引用全局 ARG，否则报 `base name (${CUDA_RUNTIME}) should not be blank`）→ commit `48e9964`。
  2. NVIDIA CUDA 12.8 只有带补丁号的 tag，`nvidia/cuda:12.8-runtime-ubuntu24.04` 不存在 → 改 `12.8.2-devel-ubuntu24.04` / `12.8.2-runtime-ubuntu24.04`（commit `58f8e7d`）。
- 最终 run `51028721072` 的 cpu（5m1s）与 gpu 两 job 全部成功；`docker manifest inspect` 确认 `ghcr.io/shijianjs/localai-unlimited-svg:latest-cpu`（amd64 压缩 61.2MB）与 `:latest-gpu-nvidia-cuda-12`（amd64 压缩 2771.2MB，瘦身生效）均可匿名拉取。

## flat run.sh 布局 + 南大镜像安装（2026-12-22）

- 后端 OCI 镜像改为 flat `run.sh` 布局（`FROM scratch` + `dist/` 平铺到 `/` + `/run.sh`），符合 LocalAI
  「已安装」后端契约（`run.sh --addr <addr>`）；`build-grpc-server.sh` 用 `ldd` 递归收集所有非 glibc 核心依赖。
- 后端 gallery/library 主 URI 指向 `oci://ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:...`（南大镜像），
  `oci://ghcr.io/shijianjs/...` 作 mirror。实测 `ghcr.io` CDN ~7.6 KB/s 且容器内不可达，`ghcr.nju.edu.cn`
  完整缓存同一 digest、免 token、3–6 MB/s、容器内可达。
- CI run `51047357314` 发布新 flat 镜像；`tests/test_registry.py` 11 项通过，含 mirror 与避免 `amd` 子串测试。
- 本地从南大源安装 CPU（31.1 MiB / 75 文件）与 GPU（1.0 GiB / 82 文件）成功，进入 `/backends/` 与「已安装」列表。

## CI GPU 镜像 EOF 根因：GGML_NATIVE（2026-12-22）

- 现象：从 `/backends` 安装体系加载 CI full GPU 镜像时，模型加载在 `srv params_parse: paged serving:
  parallel is not set, using 8 slots` 后进程被信号杀死（`exitCode=-1`，SIGILL），报 `rpc error: code =
  Unavailable desc = error reading from server: EOF`，连 `system info` 都没打印。
- 二分过程（用 `EXTERNAL_GRPC_BACKENDS` 稳定指向 `/backends/unlimited-svg-cuda12/run.sh` 排除 meta 注册干扰）：
  1. known-good `dist-gpu`（191 文件）走 `/backends` → HTTP 200 / 57569 chars SVG，排除启动路径本身；
  2. CI 目录补齐所有缺失 `.so` → 仍 EOF，排除缺库；
  3. known-good 目录仅换 CI 的 `grpc-server.bin` → 成功；仅换 CI 的 `libggml-cuda.so` → 成功；
  4. known-good 目录仅换 CI 的 `libggml-cpu.so*` → **EOF**；反向 CI 目录仅换 known-good 的
     `libggml-cpu.so*` → **HTTP 200 / 57569 chars SVG**。唯一根因锁定 `libggml-cpu.so`。
- 根因：llama.cpp `ggml/CMakeLists.txt` 中 `option(GGML_NATIVE ... ON)`（非交叉编译默认 ON），
  CI runner 用 `-march=native` 把 runner CPU 的指令集（如 AVX-512/GFNI）编进 `libggml-cpu.so` 基线，
  目标机器 CPU 不支持即 SIGILL。CI 版 `libggml-cpu.so` 1684008 B，本地构建版 1488352 B。
- 修复：`build-grpc-server.sh` 对 CPU/GPU 构建统一加 `-DGGML_NATIVE=OFF`，用通用 x86-64 基线 +
  运行时 CPU 特性调度所有优化变体；commit `7674cc1`。
- 附带清理：`GGML_CUDA_NCCL=OFF`（CI base `nvidia/cuda:12.8.2-devel` 自带 libnccl-dev，默认 ON 会把
  374 MB `libnccl.so.2` 链入 `libggml-cuda.so`，单卡推理不用 NCCL；commit `926f5b5`），GPU 镜像从
  2.27GB 降到 2.05GB。
- 另一注意点：`/backends/<name>/metadata` 的 `alias: unlimited-svg` 决定 meta 名能否解析到 concrete；
  手动 `cp` 覆盖目录或后台 gallery 刷新竞争会触发 `backend not found: unlimited-svg`，应通过官方安装 API
  重装以恢复 metadata。

## GGML_NATIVE=OFF 最终验证（2026-12-22）

- CI run `51069658743`（commit `7674cc1`）cpu（4m55s）/ gpu（~32m，GGML_NATIVE=OFF 编译更多运行时 CPU 变体）全绿；
  `ghcr.io` 与 `ghcr.nju.edu.cn` 新 GPU manifest digest 一致 `sha256:99b85a54...`。
- 南大新镜像 `libggml-cpu.so.1.2.0` = 1488352 B（与 known-good 完全一致，此前 CI 版 1684008 B），
  `libggml-cuda.so.1.2.0` = 92463168 B，无 `libnccl.so.2`，81 文件 flat 布局。
- 本地 `docker compose` 注释掉 `EXTERNAL_GRPC_BACKENDS`（无任何挂载），通过官方安装 API
  `POST /api/backends/install/unlimited-svg-cuda12` 从南大镜像全新安装进 `/backends/unlimited-svg-cuda12`，
  目录属主 `localai:localai`，`/api/backends` 的 `installedBackends=11` 含该后端。
- 最终 E2E（`verify_e2e.py`）：**HTTP 200 in 53.9s，57569 chars SVG**，GPU 显存 9066 MiB（RTX 3080 Ti CUDA 推理），
  `/backends/available` 主 URI `oci://ghcr.nju.edu.cn/...` + mirror `oci://ghcr.io/...`。
  纯「已安装」后端路径端到端打通，无需任何本地编译或外部挂载。

## 全面改用宿主官方组件库 sdk.ui（2026-12-22）

- 动机：用户要求插件 UI 全方位改用官方提供的 `sdk.ui` 组件库、不再自拼控件与样式。
- 该组件库不是 npm 包，而是宿主前端 `core/http/react-ui` 经 `sdk.ui` 运行时注入（SDK 2，见
  `hostComponents.jsx` / `hostServices.js` / `docs/content/addons/contract-reference/manifest.md`）。
- 迁移：`sdk.d.ts` 补全 `HostUI` 组件类型；`index.tsx` 全部标准控件改为
  `PageHeader / Button / Section / Field / Select / TextInput / Callout / StatusChip /
  EmptyState / TabSwitch / Modal / Code / Actions / Text`；`style.css` 从 823 行缩到 ~480 行，
  只留布局与 SVG 预览/回放/对比/参数提示专用样式。
- **portal 作用域坑**：`sdk.ui.Modal` 用 `createPortal` 渲染到 `document.body`，脱离带
  `data-addon="image-to-svg"` 的容器；宿主把 add-on CSS 作用域化为
  `:where([data-addon="image-to-svg"]) ...`，导致详情弹窗的 `.svgwb-compare` grid 与图片约束
  全部失效（`cols: none`、图片按 2048px 原尺寸堆叠、溢出）。修复：Modal 内容外层包
  `<div data-addon="image-to-svg">`（该属性仅作 CSS 作用域标记，无 JS 副作用）。
- 验证：`npm run typecheck` 与 `npm run build` 通过；产物确认 `sdk.ui` 解构 + 14 类组件调用，无
  `import React` / `require()`；zip 安装 generation 10；Playwright `check_v5.mjs` 全流程通过（
  真实 GPU 后端生成 SVG、官方组件 class 全部命中、参数 tooltip、详情四 tab 各自按钮、
  对比两栏 `327px 327px` 图片 305×305、源码 `ao-kit-code`、回放舞台 670×520、Escape 关闭弹窗），
  `errors: []`；恢复 compose 认证开关后页面仍正常（generation 10 保留）。

## 页头间距与宽详情弹窗（2026-12-22）

- 用户反馈两点：① 改用 `sdk.ui.PageHeader` 后「生成参数」标题与简介又贴在一起；② 详情弹窗对比两栏图片反而比卡片预览小，希望弹窗变宽变大。
- 根因 ①：宿主 `src/components/addons/addons.css:16` 中 `.ao-page .page-header { margin-bottom: 0 }`（为贴紧核心页 tab 条），`PageHeader` 后紧跟 `Section` 无间距。修复：`.svgwb > .ao-kit-section { margin-top: 18px }`。
- 根因 ②：`sdk.ui.Modal` 的 `maxWidth` 仅用于 `parseInt > 600` 判断 `wide`，`wide` 固定 `min(720px, 100%)`（`components.css:430`），`maxWidth="1200px"` 无效；且 portal 到 `document.body` 脱离 add-on CSS 作用域（`:where([data-addon="image-to-svg"])`），无法从插件侧加宽 `.dk-dialog`。宿主 `SideSheet` 的 `large`（1080px）未暴露给 `sdk.ui`。
- 修复：详情弹窗外壳改自绘（`.svgwb-modal` 遮罩 + `.svgwb-modal-box` `min(1280px,96vw)` + Escape 监听），内部控件仍全部 `sdk.ui.*`（Button/TabSwitch/Code/Actions/EmptyState/Text）。
- 上游类型声明需求核实：`mudler/LocalAI` 目前没有针对 addon SDK TypeScript `.d.ts` 的 issue，`core/http/react-ui` 全为 JS/JSX，未随包提供类型定义；本仓库 `ui/sdk.d.ts` 自维护 `HostUI` 类型。
- 验证：`npm run typecheck` + `npm run build` 通过，zip 安装 generation 11；Playwright `check_v6.mjs` 全流程通过——页头到参数区 gap=18px、弹窗 1280×825、对比两栏 `614px 614px` 图片 592×592、源码 `ao-kit-code`、回放舞台 1244×520、Escape 关闭、`errors: []`；恢复 compose 认证开关后页面正常。

## 详情弹窗关闭按钮移至右上角（2026-12-22）

- 用户反馈：详情弹窗「关闭」文字按钮紧跟标题，应放右上角。改为 `sdk.ui.Button`（`variant="ghost" size="sm" icon="close" title="关闭" aria-label="关闭"`），`.svgwb-detail-head` 加 `justify-content: space-between`，与标题分列两端。
- 验证：typecheck/build 通过，zip 安装 generation 12；Playwright `check_v7.mjs` 通过——关闭按钮距弹窗右缘 18px、距标题 1081px，图标渲染为 `×`，点击与 Escape 均可关闭，`errors: []`；compose 认证开关已恢复。

## 原生组件版分支 feat/native-dom-ui（2026-12-22）

- 目标：弃用 `sdk.ui` 组件库，回滚到自有实现，用 TS + 保留模式 + shadow root 与宿主 UI 解耦；只继承 `--dk-*` 主题变量，仅接口处（挂载桥接）用 `sdk.React`。图标用 `<iconify-icon>` 在线版（用户确认国内网络可用，离线打包无限期搁置）。
- 契约核实（`mudler/LocalAI/core/http/react-ui/src/addons/`）：`loader.js` 的 `isComponent` 只校验「函数或带 `$$typeof` 对象」，因此 `createAddon` 的 `Component` 只需一个极薄 React 函数组件；`cssScope.js` 只作用于 `manifest.ui.css` 注入 `<style>`，不进 shadow root；`--dk-*` tokens 全在 `:root`（`tokens.css` / `palettes.css`），是继承型自定义属性，可穿透 shadow 边界。
- 实现：按业务语义拆 `settings/`、`workspace/`、`history-view/`、`detail/`、`shared/`、`domain/`；每份 `.css` 经 esbuild `loader: { '.css': 'text' }` 内联并惰性建一份 `CSSStyleSheet`，一次性 adopt 进 shadow root；manifest 移除 `ui.css`；`sdk.d.ts` 瘦身到仅桥接所需字段。全保留：卡片按 id 用 Map 复用，`setAttempt`/`setRecord` 对同引用短路，流式 tick 不重建已完成卡片。
- 关键修复：① primary 按钮前景必须用 `--dk-on-accent`（误用 `--dk-accent-text` 导致与 `--dk-accent` 背景几乎同色、文字不可见）；② 详情弹窗补 `document` Escape 监听（幂等、关闭解绑）；③ 工作区查看 attempt 时透传 `item` 作为 source，否则对比 tab 没有原图。
- 验证：`npm run typecheck` + `npm run build` 通过（bundle 136.8KB，0 顶层 import、无 `from 'react'`/`require()`、含 `attachShadow`/`adoptedStyleSheets`/`iconify-icon`）；zip 安装 generation 16；Playwright `check_native.mjs` 全流程通过——shadow root + 5 份 adopted sheet、iconify 6 图标全加载、primary 按钮白字、真实 GPU 生成（T1 4642 chars）、详情 1280×824 关闭按钮距右 18px、对比两栏 592×592、源码 2421 chars、回放 47 帧、Escape 关闭、历史 1 条带缩略图，`errors: []`；恢复 compose 授权开关后 generation 16 保留。

## 语义标签名 <ish-*>（2026-12-23）

- 用户反馈：喜欢自定义元素标签名带来的「F12 一目了然、整齐、便于 debug」，且注册不麻烦——`ktjs-dom-kit` 的 `DefineIfMissing.kt` 也只是 `if (customElements.get(name) != null) return; customElements.define(name, ref)` 这样一个小方法；`ui-code-style/references/elements.md` 亦约定 `defineIfMissing` 便于重复 import。
- 实现：`ui/src/shared/tags.ts` 声明 14 个 `<ish-*>` 标签 + `defineIfMissing` / `defineTags`（`createAddon` 入口调用一次）；各业务区块的容器从 `<div class="ish-*">` 换成对应语义标签并保留 class。`ish-*` 是 light-DOM 语义容器，整页仍只在一个 shadow root 装配样式；自定义元素默认 `display: inline`，故 `base.css` 给所有 `ish-*` 标签补 `display: block` 兜底，具体布局由 `.ish-*` 类规则覆盖。
- 验证：typecheck/build 通过（bundle 137.8KB）；zip 安装 generation 17；F12 树确认 14 标签注册、`<ish-app>` 下按区块分层；`check_native.mjs` 全流程复测通过（真实 GPU 生成、对比两栏 592×592、回放 56 帧、Escape 关闭、历史 1 条），`errors: []`；恢复 compose 授权开关后 generation 17 保留。

## 全方位 iconify + 压缩排版（2026-12-23）

- 用户反馈：既然上了 iconify，就全方位应用（按钮、tab、参数信息图标）；页头简介「被截断」、生成参数两行 + 简介两行太长，参考官方 studio 压成简短一行，说明装不下用信息图标悬浮显示。
- 实现：`shared/dom.ts` 新增 `infoTip(text)`（`lucide:info` + `.ish-tip__bubble` 悬浮气泡）；主 tab / 详情四 tab / 工具条 / 卡片操作 / 刷新按钮 / 参数标签全部加语义图标；页头简介与「生成参数」标题压成单行，长说明移入 `infoTip`。气泡初版向上展开（`bottom: calc(100% + 8px)`）在页头处被裁剪，改为向下展开（`top: calc(100% + 8px)`）。
- 验证：typecheck/build 通过（bundle 139.1KB）；zip 安装 generation 19；Playwright `check_native.mjs` 全流程通过——26 个 `<iconify-icon>` 全加载、`6` 个 infoTip、页头简介行高 20px / 生成参数标题行高 23px（均单行）、真实 GPU 生成、详情 1280×824 关闭按钮距右 18px、对比两栏 592×592、源码 10624 chars、回放 120 帧、Escape 关闭、历史 1 条，`errors: []`；`check_icons.mjs` 确认悬浮气泡完整可见无裁剪；恢复 compose 授权开关后 generation 19 保留。

## 卡片按钮防换行：首按钮带文字 + 其余纯图标（2026-12-23）

- 用户反馈：加图标后卡片操作按钮换行了；建议每组第一个主按钮保留文字，后面按钮改纯图标，按钮用 `title` 之类浮框加说明。
- 实现：`shared/dom.ts` 新增 `iconButton(title, ico, onClick, variant)` 生成 `ish-btn--icon`（28×28，原生 `title` + `aria-label` 说明）；工作区卡片操作行「生成 SVG」（首，带文字）+ 清空结果/移除（图标）、尝试卡「回放」（首）+ 复制/下载（图标）、工作区工具条「添加图片」「批量生成」（主，带文字）+ 取消/清空工作区（图标）、历史卡「添加到工作区」（首）+ 下载 SVG/删除（图标）；`.ish-card-info .ish-actions` 与 `.ish-attempt-actions` 设 `flex-wrap: nowrap`；详情弹窗宽 1280px 保留文字按钮并统一补 `title`。
- 验证：typecheck/build 通过（bundle 140.6KB）；zip 安装 generation 20；Playwright `check_cards.mjs` 复现两张卡片 + 真实生成 + 历史卡，四组操作行 `singleLine: true`（行高=最高按钮高 36px），每个按钮 `title` 非空；`check_native.mjs` 全流程通过（真实 GPU 生成、详情 1280×822、对比两栏 592×592、回放、Escape 关闭、历史 1 条），`errors: []`；恢复 compose 授权开关后 generation 20 保留。

## 空状态按钮图标颜色反了（2026-12-23）

- 用户反馈：空状态「选择图片」primary 按钮内的图标是深色，与白色文字不一致。
- 根因：`base.css` 的 `.ish-empty iconify-icon` 是后代选择器，把空状态里所有图标（包括按钮内的）都设成 `font-size: 32px; color: var(--dk-muted)`，覆盖了 `.ish-btn--primary` 的 `--dk-on-accent` 白色前景与 `.ish-btn iconify-icon` 的 `1.1em`。
- 修复：改为直接子选择器 `.ish-empty > iconify-icon`，只命中顶部独立插画；按钮内图标继承按钮前景。
- 验证：typecheck/build 通过（bundle 140.8KB）；zip 安装 generation 21；Playwright `check_empty_icon.mjs` 确认按钮图标 `rgb(255,255,255)` / 14.3px（与文字一致）、顶部插画 `rgb(77,84,120)` / 32px，`errors: []`；`check_native.mjs` 全流程通过；compose 授权开关已恢复。

## 正式项目化：中英双语 + 初始化页 + Release/文档站（2026-12-23）

- 目标：从探索性项目转为正式项目——logo 替换（`assets/logo.svg`）、README 精简（原理搬进开发文档）、中英双语（中文下默认走 gh-proxy / 南大 ghcr / ModelScope）、以插件为入口的「初始化」页一键注册模型与推理引擎源、插件发 GitHub Release（默认安装改为现成二进制或 `addons-index.yaml` 注册表 URL）、Docusaurus 文档站（用户指南 + 开发指南双栏，en/zh-Hans 双语，本地搜索，GitHub Pages）。
- 实现：新增 `shared/i18n.ts`（按 `navigator.language` + `localStorage` 选语言，带切换按钮与区域地址选择），全局 UI 字符串（含 `domain/` 报错与迁移元数据）走 `t()`；新增 `domain/sources.ts`（移植 `apply_sources.py` 的源注册逻辑）与 `setup/setup.ts` + `setup/setup.css` + 第 15 个语义标签 `<ish-setup>`，third tab「初始化」调用 `sdk.core.fetch('/api/library/sources')`；`.github/workflows/addon.yml` 与 `scripts/generate_addon_index.py` 把 zip + digest 固定的 `addons-index.yaml` 发到 Release；`docs/` 建 Docusaurus 站（沿用 duckfn-kuva 的双栏/双语/本地搜索约定，不含 duckfn-docs-kit），`.github/workflows/DeployDocs.yml` 用 `GITHUB_TOKEN` 自动获得 `pages: write` / `id-token: write`。
- 验证：UI `npm run typecheck` + `npm run build` 通过（6 份 CSS sheet，bundle 158.8KB）；文档站 `npm run typecheck` + `npm run build` 通过（en + zh-Hans 双语言、`onBrokenLinks: throw` 无断链、本地搜索索引生成）；zip 安装 generation 22；Playwright `check_setup_i18n.mjs` 通过——中文标题「图片转 SVG」、三主 tab「工作区/历史/初始化」、6 份 adopted sheet、32 个 iconify 图标；「初始化」页显示「一键初始化」「刷新状态」、已读取 10 个 library source、2 条 `unlimited-svg-*` 源（均「已启用」）、中文下 `addons-index.yaml` 走 gh-proxy；切语言后英文标题 "Image to SVG"、tabs Work/History/Setup、Setup 标题 "Initialize registries"、英文下走 GitHub 原址；`errors: []`。compose 授权开关已恢复。

## v0.1.0 发布与 Pages 上线（2026-12-23）

- `54793f3` 推送 main；`DeployDocs.yml` 首次因仓库未启用 Pages 失败，通过 `gh api -X POST repos/shijianjs/localai-unlimited-svg/pages -f build_type=workflow` 一键启用（用户要求 gh 自动加权限），重跑 `51302507143` 全绿，`https://shijianjs.github.io/localai-unlimited-svg/` 与 `/zh-Hans/` 均返回 200。
- 手动触发 `addon.yml`（`51302525759`）验证 CI 打包链路成功；打 `v0.1.0` tag 触发 `addon.yml`（`51303016372`）与 `backend.yml`（`51303016385`）。
- Release `v0.1.0` 发布成功，含 `image-to-svg-0.1.0-linux-amd64.zip` 与 `addons-index.yaml`；从 Release 下载 zip 校验 sha256 = `6b336b391de1854202d925c1ebe33e2c035dd4babc70d7f78a6b8becb8b16197`，与索引 `digest` 一致。
- `backend.yml` run `51303016385` 全绿（cpu 6m30s、gpu 23m29s），`ghcr.io/shijianjs/localai-unlimited-svg:latest-cpu` 与 `:latest-gpu-nvidia-cuda-12` 已由 `v0.1.0` tag 发布；南大镜像 `ghcr.nju.edu.cn` 与 `ghcr.io` mirror 均可用。

## 文档站改用 duckfn-kuva 架子（2026-12-23）

- 用户反馈：自造 Docusaurus 架子出现宽度不对、未对齐、按钮颜色不对、logo 没出来等问题；这些在 duckfn 系列 / ktjs 系列已解决过多次，要求完全模仿 duckfn-kuva、加 `duckfn-docs-kit` 依赖，直接拷文件夹改 markdown。
- 根因（自造架子）：首页 `<img src="/img/logo.svg">` 是绝对路径，在 GitHub Pages 子路径 `/localai-unlimited-svg/` 下解析到站点根导致 404；hero/按钮/配色为自写 CSS，与 kuva 不一致。
- 修复：把 `duckfn-kuva/docs` 的架子整体拷过来（`<dfk-hero>/<dfk-features>/<dfk-next-steps>`，`home.css`、`kit.css` 品牌 tokens、`dfkTocToggle`、本地搜索、i18n 结构、`package.json` 含 `duckfn-docs-kit ^0.11.0`），只替换项目文案/URL/语言与 `extension-version.ts=0.1.0`，`dfkExtensions` 的 `preload: []`（本项目无 DuckDB wasm）。`<dfk-hero>` 经 kit 的 `re()` 自动给 `logo-src` 补 baseUrl，logo 在子路径下正确显示。
- 验证：本地 `npm ci` + `npm run typecheck` + `npm run build` 通过（en + zh-Hans）；Playwright `check_docs.mjs` 截图确认 logo 加载（1024px 宽、`/localai-unlimited-svg/img/logo.svg`）、hero 全宽 1280、按钮 `rgb(20,69,155)` 蓝色、特性卡片对齐、`errors: []`；提交 `cd598cf`，Deploy Docs run `51320672273` 全绿。

## 模型页选库为空：上游 UI 分页筛选局限（2026-12-23）

- 用户反馈：模型页选中 `Unlimited-SVG models` 库后显示「未找到模型」。
- 排查：`/api/library/sources` 中 `unlimited-svg-models` 已启用，URL `gh-proxy.com/.../models/dist/gallery.yaml` 可拉取；`/models/available` 与 `/api/models` 均含 3 条 `unlimited-svg-*` 模型（`gallery: "Unlimited-SVG models"`），索引本身完全正常。
- 根因：LocalAI 前端 `Models.jsx` 的 `fetchModels()` 请求 `/api/models?page=X&items=30`（服务端分页，共 1431 条 / 48 页），而库筛选 `filterRowsBySource(models, librarySource)` 只在**客户端对当前页 30 条**做匹配，未下推 `source` 到服务端；3 条 unlimited-svg 排在末尾（第 48 页），故选中该库时当前页过滤结果为空。属上游 UI 局限，非本仓库索引问题。
- 规避：模型页搜索框输入 `unlimited-svg`（`term` 会下推服务端，可返回 3 条），或直接用插件「初始化」页 + 已安装模型列表，无需在「探索」页按库筛选。

## 文档站主题色对齐 logo + 补全官方量化（2026-12-23）

- 用户反馈：kuva 蓝色与 logo 墨绿 `#005e6c` 不搭；模型页通过搜索框直接搜 `unlimited-svg` 可用（按库筛选为空属上游 UI 局限，无需再改）；官方 ModelScope 模型不止 3 个量化，要求补全别漏。
- 主题色：保持 `duckfn-kuva/docs` 架子与 `duckfn-docs-kit` 完全不动，只在 `docs/src/css/custom.css` 中于 `@import 'duckfn-docs-kit/src/kit.css'` 之后重新声明同一批 `--ifm-color-primary*` 与 `--duckfn-*` 自定义属性（经 shadow 边界继承），把品牌色换成 logo 的 `#005e6c`（浅色）/ `#45c4b8`（深色），按钮底色深色模式另设 `#007d8a`（白字 4.88:1），装饰线用 logo 的 `#24b9ac`。色阶按原模板相同亮度比例推导，对比度逐项核算。
- 补全量化：核对 ModelScope `repo/files` API 与 `MANIFEST`，官方共 5 个主 GGUF（IQ4_XS / Q4_K_M / Q5_K_M / Q6_K / Q8_0）+ 2 个 mmproj（Q8_0 / BF16）。`models/generate.py` 拆出 `MMPROJ_Q8` / `MMPROJ_BF16` / `QUANTS`（5 条，各配 Q8_0 投影）/ `VARIANTS`（`q8_0-bf16proj` 配 BF16 投影），`catalog()` 统一产出 6 条 gallery + 6 条 library，sha256 全部来自官方 MANIFEST；`tests/test_registry.py` 同步更新断言。
- 验证：模型注册表重生成 6 + 6 条，`python -m unittest discover -s tests` 11 项全过；文档站 `npm run typecheck` + `npm run build` 通过；Playwright `check_docs.mjs` 确认 en/zh 首页按钮 `rgb(0, 94, 108)`、logo 加载、hero 全宽 1280、`errors: []`；`check_docs_theme.mjs` 确认浅色 `--ifm-color-primary=#005e6c` / `--duckfn-btn-bg=#005e6c`、深色 `#45c4b8` / `#007d8a`、装饰线 `rgb(36,185,172)`；文档页侧栏选中项与正文链接 `rgb(0, 94, 108)`，`errors: []`。

## 三套注册表拆分国内版/国外版 + Setup 页开关（2026-12-23）

- 用户要求：模型、后端、插件三套注册表都分别生成国内版和国外版、不混在一块儿；国外版直接用 Hugging Face / ghcr.io / GitHub；国内版 YAML 的注释与描述也本地化成中文；插件「初始化」页加勾选框切换是否国内版。
- 目录与生成器：`models/generate.py`、`backends/generate.py` 新增 `--region cn|intl|both`（默认 both），输出 `models/dist/{cn,intl}/{gallery,library}.yaml` 与 `backends/dist/{cn,intl}/{gallery,library}.yaml`，删除旧混合版平铺文件；`scripts/generate_addon_index.py` 新增 `--region` / `--out-dir`，输出 `addons-index-cn.yaml`（artifact 经 gh-proxy，中文注释）与 `addons-index-intl.yaml`（直连 GitHub，英文注释）；`addon.yml` 同时生成并上传两份到 Release。核验 Hugging Face 官方仓库与 ModelScope 的 7 个 GGUF 文件名/sha256 完全一致。
- 区域差异：模型 cn=ModelScope `resolve/master` + 中文描述/注释，intl=`huggingface.co/.../resolve/main` + 英文；后端 cn=南大 ghcr 主 URI + `ghcr.io` mirror + ModelScope urls，intl=`ghcr.io` 主 URI、无 mirror + Hugging Face urls；插件 cn artifact 前缀 `https://gh-proxy.com/`，intl 直连。
- UI：`shared/i18n.ts` 增加独立的 `region` 状态（默认中文→cn、英文→intl，localStorage 持久化），`addonIndexUrl(region)` 指向 `addons-index-<region>.yaml`；`domain/sources.ts` 按 region 拼 `models/dist/<region>/…`；`setup.ts` 增加「使用国内版源」checkbox，切换时原地更新说明、插件索引链接与一键初始化目标；`index.ts` 的 `applySources(base, edition)` 透传 region。
- 验证：Python 单测 12 项全过（覆盖 cn/intl 两套 URI、注释语言、sha256 一致、后端镜像/mirror 差异、apply_sources region）；UI `npm run typecheck` + `npm run build` 通过（161.2KB）；为 v0.1.0 Release 补传 `addons-index-cn.yaml` / `addons-index-intl.yaml`（基于已发布 zip，digest 仍为 `6b336b39…`），两个 URL 均 200；本地安装 generation 24（安装时临时开 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH`，装完恢复 compose）；Playwright `check_setup_edition.mjs` 确认默认勾选、切换后说明与插件索引链接变化、刷新后保持；`check_setup_edition_apply.mjs` 确认一键初始化在 cn→intl→cn 三次切换中分别注册 `models/dist/cn|intl/gallery.yaml` 与 `backends/dist/cn|intl/gallery.yaml`，`errors: []`。
- 发布：版本号升至 0.1.1（`manifest.json`、`addonZipUrl`、`extension-version.ts`、README/安装文档同步），提交 `916a7a2` 推送 main；打 `v0.1.1` tag 触发 `addon.yml` run `51329188341` 全绿，Release v0.1.1 含 `image-to-svg-0.1.1-linux-amd64.zip`、`addons-index-cn.yaml`、`addons-index-intl.yaml`（digest 均为 `sha256:72e68d07…`，artifact 分别为 gh-proxy 代理与 GitHub 直连，注释分别为中文与英文）；`DeployDocs` run `51329085991` 全绿，线上安装文档已显示 `models/dist/cn|intl` 与 `addons-index-cn|intl`；`backend.yml` run `51329188199` 同步重建镜像（无后端改动，幂等）。

## 剪贴板粘贴截图（2026-12-23）

- 用户要求：「添加图片」支持粘贴剪贴板图片，便于把生成 SVG 里不满意的小块区域截图粘贴进去重新生成，再到 Inkscape 之类软件编辑。
- `index.ts`：`clipboardImages(data)` 从 `ClipboardEvent.clipboardData.items`（回退 `files`）提取 `image/*`，按 `paste-<时间戳>.<ext>` 重命名避免重复；`onDocumentPaste` 在 `mount()` 时挂到 `document`、`dispose()` 时移除，仅在工作区 tab 且非 busy 时拦截含图片的粘贴并调用 `addFiles`；`pasteFromClipboard()` 供显式按钮调用，优先 `navigator.clipboard.read()`，无权限时提示 `Ctrl+V / ⌘V`。
- `workspace.ts`：`WorkspaceHost` 增加 `onPaste`，工具条新增「粘贴截图」按钮（`lucide:clipboard-paste`），同步更新 hint 与空状态文案（中英双语）。
- 验证：UI `npm run typecheck` + `npm run build`、Python 单测 12 项、docs typecheck + build（en + zh-Hans）全过；本地安装 generation 26 并用 Playwright 构造 `ClipboardEvent` 派发带 PNG 的 `DataTransfer`，确认 `defaultPrevented: true`、工作区新增 `paste-20261223-232511.png` 卡片并完成预处理（`2048×1365`）、底部提示「已粘贴图片」、`errors: []`；`check_paste_button.mjs` 确认「粘贴截图」按钮在无剪贴板权限时给出 `Ctrl+V` 友好提示不报错，切到「历史」tab 时粘贴不被拦截。
