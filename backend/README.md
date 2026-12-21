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

这是 CPU-only 的试水镜像。本地 demo 的 CUDA 构建脚本在
`S:\workspace\software\unlimited-svg-local\scripts\build_llama.ps1`，
要做 GPU 版可参考它的 `-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=86` 参数。

## 挂载到 LocalAI

编出来的 gRPC server 通过外部后端机制挂进 LocalAI，不用做 gallery：

```bash
local-ai --external-grpc-backends "unlimited-svg:/path/to/grpc-server"
```

或者做成 OCI 镜像后在 backend gallery 里声明 `uri: oci://...`。
后者才是可分发形态，但试水阶段前者更快。
