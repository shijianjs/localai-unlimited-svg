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

Docker（不需要本地源码）：

```bash
docker build -f backend/Dockerfile -t localai-unlimited-svg:cpu .
```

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
