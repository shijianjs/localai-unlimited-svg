# Backend layer: patched llama.cpp gRPC server

这一层验证"推理引擎"扩展点：把 Unlimited-SVG 的补丁套到 LocalAI 的 llama-cpp 后端源码上，编出 gRPC server。

## 补丁策略

`patches/` 里两个文件按序套用：

1. `0200-unlimited-svg-upstream-clean.patch` — 模型仓原补丁的 7 个文件，在 LocalAI pin `467be7e` 上能干净套用（带 offset/fuzz）。
2. `0201-unlimited-svg-localai-pin.patch` — 手工适配的 `mtmd-model.cpp`。**关键**：原补丁的这个文件带 fuzz 会套进 `CHATTERBOX`（音频）分支，编译能过但功能无效；适配版确保代码落在 `DEEPSEEKOCR` 分支。

已用 `patch --dry-run` 顺序验证，且实际套用后检查了语义位置（见 `docs/verification.md`）。

## 构建

本地（Linux，需要有 LocalAI 源码）：

```bash
LOCALAI_SRC=/path/to/LocalAI bash backend/build-grpc-server.sh
# 产出 backend/dist/grpc-server
```

Docker（不需要把 LocalAI 源码放进仓库；用命名构建上下文指向本地源码）：

```bash
docker build \
  --build-context localai=/path/to/LocalAI \
  -f backend/Dockerfile \
  -t localai-unlimited-svg:cpu .
```

`build-grpc-server.sh` 优先使用 `backend/cache/llama.cpp-<pin>.tar.gz`（宿主机预下载、放入构建上下文），
没有缓存时才按 gh-proxy 优先、GitHub 直连回退下载，并先 `tar -tzf` 校验完整性。
之后手工执行 LocalAI 的 `prepare.sh` 套上 69 个补丁，最后套本项目的两个补丁。
这样绕开容器里不稳定的 `git fetch`。CPU 试水构建只用于验证编译链，实际推理建议换成 CUDA 构建。

产物不是一个裸 ELF：`backend/dist/` 里包含 `grpc-server` wrapper、真实 `grpc-server.bin`
和 `libggml*/libllama*/libmtmd*` 动态库。wrapper 会设置 `LD_LIBRARY_PATH`，
所以本地挂载时整个目录都要挂进去。最终 OCI 镜像的 runtime stage 还会额外安装
grpc/protobuf/absl/jpeg 等系统库，`/grpc-server` 负责转发到 wrapper。

### GPU 构建

`backend/Dockerfile.gpu` 产出带 CUDA 的后端镜像，本地已用 RTX 3080 Ti（sm_86）验证：

```bash
docker build \
  --build-context localai=/path/to/LocalAI \
  -f backend/Dockerfile.gpu \
  -t localai-unlimited-svg:gpu .
```

要点：
- 复用缓存的 `localai-unlimited-svg:builder`（依赖齐全），只从 LocalAI CUDA 镜像 `COPY /usr/local/cuda`
  到**构建阶段**，避免国内拉多 GB `nvidia/cuda` 基础镜像和 `apt-get update` 的极慢速度。
  CUDA 版本需与 LocalAI 镜像一致（12.8）。
- `build-grpc-server.sh` 用 `GGML_CUDA=ON CUDA_ARCHITECTURES=86 JOBS=4` 驱动编译。
- 两个国内镜像特有的坑，已由仓库文件解决：
  - LocalAI CUDA 镜像没有 `nvml.h` → `backend/cuda/nvml.h` 提供最小声明桩。
  - 镜像只有 CUDA runtime 没有 driver stub → `-DGGML_CUDA_NO_VMM=ON` 绕开 `libcuda.so` 链接，
    用常规 `cudaMalloc` 分配，仍是完整 GPU 推理。
- **runtime 只拷 3 个 CUDA 运行库**：早期 runtime 直接 `COPY /usr/local/cuda`，把整棵 CUDA 目录
  （静态库、nvvm、头文件、cufft/cusparse/cusolver/curand/nvrtc 等）都打进镜像，`gpu` 图一度 9.7GB。
  `ldd` 显示 `libggml-cuda.so` 实际只依赖 `libcudart.so.12`、`libcublas.so.12`、`libcublasLt.so.12`
  （合计 ~830MB），现在 runtime 只拷这三个文件并放进 `LD_LIBRARY_PATH=/opt/unlimited-svg`，
  镜像降到 **2.27GB**（仍含 CPU 版基础层与重复 .so 链），实测 GPU 推理不变。
- 产物在 `backend/dist-gpu/`（`.gitignore` 已排除）；本地把它挂到 `/opt/unlimited-svg` 即可走 GPU。

本地 demo 的 CUDA 构建脚本在 `S:\workspace\software\unlimited-svg-local\scripts\build_llama.ps1`，
其 `-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=86` 与这里的思路一致。

### CI 发布镜像

`backend/Dockerfile.gpu.ci` 是给 GitHub Actions 用的自包含 CUDA 12 构建（只拉公开的
`nvidia/cuda:12.8-*` 基础镜像，不依赖本地缓存的 builder）。`.github/workflows/backend.yml`
在打 `v*` tag 或手动触发时，分别用 `Dockerfile`（CPU）和 `Dockerfile.gpu.ci`（GPU）
构建并推送到 ghcr.io：

- `ghcr.io/shijianjs/localai-unlimited-svg:latest-cpu`
- `ghcr.io/shijianjs/localai-unlimited-svg:latest-gpu-nvidia-cuda-12`

标签刻意不带 `amd64`：LocalAI 的 `IsBackendCompatible` 把 `name + uri` 里的 `amd` 子串
当作 AMD/ROCm 专用标记，会让 CPU 镜像在 NVIDIA 宿主上被过滤掉。

这两个标签正是 `backends/dist/{cn,intl}/*.yaml` 里声明的 OCI 镜像，所以发布后别人可以直接从
LocalAI 后端列表安装（meta backend 按宿主能力自动选 CPU 或 CUDA 12）。`CUDA_ARCHITECTURES`
默认 `86`（RTX 3080 Ti），可在 workflow_dispatch 或构建时改成 `"75;80;86;89;90"` 覆盖更多卡。

## 挂载到 LocalAI

编出来的 gRPC server 通过外部后端机制挂进 LocalAI，不用做 gallery：

```bash
local-ai --external-grpc-backends "unlimited-svg:/path/to/grpc-server"
```

或者做成 OCI 镜像后在 backend gallery 里声明 `uri: oci://...`。
`EXTERNAL_GRPC_BACKENDS` 在模型加载时优先于 gallery URI，因此本地挂载 patched server 与
注册 `unlimited-svg-backends` 源可以共存：列表里能看到引擎，实际推理仍走本地挂载。
