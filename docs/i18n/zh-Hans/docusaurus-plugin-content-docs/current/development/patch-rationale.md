---
sidebar_position: 3
title: 补丁原理
---

# 为什么引擎需要补丁

Unlimited-SVG 的 mmproj 是 `unlimitedsvg` projector 类型，上游 `llama.cpp` 尚未合并支持（PR [#33436](https://github.com/ggml-org/llama.cpp/pull/33436) 仍 open），未打补丁的构建报 `unknown projector type: unlimitedsvg`。模型仓的 `llama.cpp-unlimited-svg.patch` 改 8 个文件、约 140 行，核心是把 projector 映射到 `deepseekocr` 路径并关掉 tiling。

## Pin 与补丁顺序

- 模型要求 llama.cpp `ce94c097bc2e6d8023728ce9f85de8247264d8b7`。
- LocalAI 的 llama-cpp 后端 pin 在 `467be7e230bcba3ba9464fd6b3e594b3c6ed1beb`。构建时下载源码到 `llama.cpp/`，再按文件名顺序 `patch -p1` 应用 `patches/*.patch`。
- 在该 pin 上 dry-run：8 个文件里 7 个可套用（带 offset/fuzz），只有 `mtmd-model.cpp` 需要手工适配（`max_tiles` 断言变严、`warmup_image_size` 赋值位置改变）。

**关键陷阱**：原补丁的 `mtmd-model.cpp` hunk 带 `--fuzz=3` 会「成功」套进 `CHATTERBOX`（音频）分支——编译能过但功能无效。适配版 `0201-unlimited-svg-localai-pin.patch` 确保代码落在 `PROJECTOR_TYPE_DEEPSEEKOCR`。本地补丁命名要排在 LocalAI 自带补丁之后（如 `0200-...`、`0201-...`）。LocalAI 自带的 69 个补丁里只有 `0115-sophon.patch` 碰 mtmd，不冲突。

## 输入契约

mmproj 位置表固定为 **2048×2048 灰底**（`rgb(127,127,127)`）输入。原图直传会丢细节（2001 字符 SVG vs pad 后 4308 字符）。

浏览器预处理 `domain/prepare-image.ts` 与 Pillow 的 `prepare_image` 逐像素一致：EXIF 转正、alpha 压到白底、比例 BICUBIC 缩放（权重归一化到 22 位定点，水平 pass 后先量化回 8 位再垂直 pass），再居中放上 2048² 灰底画布。实测 `max diff 0`。普通 canvas `drawImage` 的重采样核由浏览器定义，细线会分叉。

prompt 为 `' SVG:'`（带前导空格），chat template `deepseek-ocr`，本地 demo 用 `--temp 0 -n 30000 -c 32768`。

## CUDA 构建要点

- `GGML_CUDA=ON`、`CUDA_ARCHITECTURES=86`、`GGML_CUDA_NO_VMM=ON`（绕开 CUDA VMM driver API）、`GGML_CUDA_NCCL=OFF`（避免链入 374 MB `libnccl.so.2`）。
- `GGML_NATIVE=OFF` 必须加：GitHub runner 用 `-march=native` 按自身 CPU 编译，换 CPU 加载 `libggml-cpu.so` 时 SIGILL。这正是 CI GPU 镜像加载模型 EOF 的真正根因。
- runtime 只拷 `libggml-cuda.so` 实际依赖的 3 个 CUDA 库（`libcudart.so.12`、`libcublas.so.12`、`libcublasLt.so.12`），GPU 镜像从 9.7 GB 降到约 2.27 GB。
- `backend/cuda/nvml.h` 是给 LocalAI CUDA 镜像（缺 `nvml.h`）准备的最小声明桩。
