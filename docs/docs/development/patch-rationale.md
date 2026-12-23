---
sidebar_position: 3
title: Patch rationale
---

# Why the engine needs a patch

Unlimited-SVG's mmproj uses the `unlimitedsvg` projector type, which upstream `llama.cpp` has not merged (PR [#33436](https://github.com/ggml-org/llama.cpp/pull/33436) is still open). An unpatched build fails with `unknown projector type: unlimitedsvg`. The model repo's `llama.cpp-unlimited-svg.patch` touches 8 files / ~140 lines: essentially it maps the projector onto the `deepseekocr` path and disables tiling.

## Pin and patch order

- The model requires llama.cpp `ce94c097bc2e6d8023728ce9f85de8247264d8b7`.
- LocalAI's llama-cpp backend is pinned at `467be7e230bcba3ba9464fd6b3e594b3c6ed1beb`. The build downloads that source into `llama.cpp/` and applies `patches/*.patch` in filename order via `patch -p1`.
- Dry-run on the LocalAI pin: 7 of 8 files apply cleanly (with offset/fuzz); only `mtmd-model.cpp` needs manual adaptation (`max_tiles` assertion tightened, `warmup_image_size` assignment moved).

**Critical trap:** the original `mtmd-model.cpp` hunk with `--fuzz=3` applies *successfully* into the `CHATTERBOX` (audio) branch — compilation passes but the feature is dead. The adapted patch `0201-unlimited-svg-localai-pin.patch` ensures the code lands in `PROJECTOR_TYPE_DEEPSEEKOCR`. Name local patches so they sort after LocalAI's own patches (e.g. `0200-...`, `0201-...`). Of LocalAI's 69 built-in patches, only `0115-sophon.patch` touches mtmd and does not conflict.

## Input contract

The model's mmproj position table is fixed for **2048×2048 gray-padded** input (`rgb(127,127,127)`). Sending the raw image loses detail (2001 characters of SVG vs 4308 after padding).

The browser preprocessing in `domain/prepare-image.ts` reproduces Pillow's `prepare_image` pixel-for-pixel: EXIF transpose, flatten alpha on white, proportional BICUBIC resize (weights quantized to 22-bit fixed point, horizontal pass quantized back to 8 bits before the vertical pass), then center on the 2048² gray canvas. Verified `max diff 0`. A plain canvas `drawImage` uses a browser-defined kernel and diverges on thin lines.

The prompt is `' SVG:'` (leading space required), chat template `deepseek-ocr`, with `--temp 0 -n 30000 -c 32768` in the local demo.

## CUDA build notes

- `GGML_CUDA=ON`, `CUDA_ARCHITECTURES=86`, `GGML_CUDA_NO_VMM=ON` (bypasses the CUDA VMM driver API), `GGML_CUDA_NCCL=OFF` (avoids linking a 374 MB `libnccl.so.2`).
- `GGML_NATIVE=OFF` is mandatory: GitHub runners compile with `-march=native` for their own CPU, which triggers SIGILL on other CPUs when loading `libggml-cpu.so`. This was the real root cause of CI GPU image EOF on model load.
- Runtime stage copies only the three CUDA libraries actually needed by `libggml-cuda.so` (`libcudart.so.12`, `libcublas.so.12`, `libcublasLt.so.12`), keeping the GPU image around 2.27 GB instead of 9.7 GB.
- `backend/cuda/nvml.h` is a minimal declaration stub for LocalAI's CUDA image, which lacks `nvml.h`.
