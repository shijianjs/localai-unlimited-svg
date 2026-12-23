---
sidebar_position: 2
title: Installation
---

# Installation

Everything is prebuilt on GitHub: a Release zip for the add-on, a digest-pinned add-on library index, model/backend YAML indexes and CPU/GPU OCI images. You do **not** need to compile llama.cpp or build a Docker image yourself.

## Region and URLs

All three registries (models, backends, add-ons) are generated as two separate editions — one for mainland China, one for the rest of the world — never mixed in a single file:

| Resource | Mainland China (cn) | Global (intl) |
| --- | --- | --- |
| Model YAML | `gh-proxy.com/.../models/dist/cn/{gallery,library}.yaml` | `raw.githubusercontent.com/.../models/dist/intl/{gallery,library}.yaml` |
| Backend YAML | `gh-proxy.com/.../backends/dist/cn/{gallery,library}.yaml` | `raw.githubusercontent.com/.../backends/dist/intl/{gallery,library}.yaml` |
| Add-on library index | `gh-proxy.com/.../releases/latest/download/addons-index-cn.yaml` | `.../releases/latest/download/addons-index-intl.yaml` |
| Backend OCI image | `ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:...` | `ghcr.io/shijianjs/localai-unlimited-svg:...` |
| Model weights | ModelScope | Hugging Face |

The add-on's **Setup** tab has a checkbox (**Use China mirror sources**). It defaults to on in Chinese UI and off in English UI, can be toggled independently, and persists in the browser. The cn YAML files also carry Chinese comments and descriptions; the intl files are English.

## 1. Install the add-on

**Option A — from the prebuilt zip (simplest):**

1. Download `image-to-svg-0.1.2-linux-amd64.zip` from the [latest Release](https://github.com/shijianjs/localai-unlimited-svg/releases/latest).
2. In LocalAI, open **Add-ons → Install from file** and upload the zip.

**Option B — from the registry URL (recommended for upgrades):**

Register the add-on library index as an `addon` library source, then install **Image to SVG** from the Add-ons catalog. Because the index pins the zip by SHA256, upgrades are verified automatically.

From the CLI against a running LocalAI:

```bash
python scripts/install_addon.py --url http://localhost:6547
# or point at a downloaded Release zip:
python scripts/install_addon.py --zip dist/addons/image-to-svg-0.1.2-linux-amd64.zip
```

If LocalAI was started without sign-in and refuses add-on installation with `no_auth`, temporarily set `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true`, install, then restart without the flag.

## 2. Initialize the registries

Open `http://localhost:6547/app/addons/image-to-svg/convert` and switch to the **Setup** tab. Click **Initialize now**: it registers the model and backend indexes as library sources (mirroring `scripts/apply_sources.py`), then prompts you to restart LocalAI.

LocalAI captures the model/backend gallery list at startup, so a restart is required before the new entries appear. You can also do this from the command line:

```bash
python scripts/apply_sources.py --url http://localhost:6547 --dry-run
python scripts/apply_sources.py --url http://localhost:6547
# restart LocalAI
```

Pass `--format library` for library-format indexes, or `--no-backends` if you use `EXTERNAL_GRPC_BACKENDS`.

## 3. Install the backend engine

Under **Backends → Available**, install one of:

- `unlimited-svg-cuda12` — NVIDIA GPU (`ghcr.nju.edu.cn/...:latest-gpu-nvidia-cuda-12`)
- `unlimited-svg-cpu` — CPU (`ghcr.nju.edu.cn/...:latest-cpu`)

The image root is flat (`/run.sh` + `/grpc-server.bin` + all `.so` files), matching LocalAI's OCI backend contract, so it moves into **Installed** and can serve real inference. If you previously set `EXTERNAL_GRPC_BACKENDS`, remove it — it takes priority over the gallery URI and would shadow the installed backend.

## 4. Generate your first SVG

Back in the add-on, select `unlimited-svg-q5_k_m` (or another `unlimited-svg-*` model), upload an image and click **Generate SVG**. See [Using the add-on](./using.md).

All five official main GGUF quants from [Xylolabs/Unlimited-SVG-GGUF](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF) are registered, paired with the recommended `mmproj-Unlimited-SVG-Q8_0.gguf` projector (smallest to largest):

- `unlimited-svg-iq4_xs` (1.64 GB) · `unlimited-svg-q4_k_m` (1.95 GB) · `unlimited-svg-q5_k_m` (2.22 GB) · `unlimited-svg-q6_k` (2.61 GB) · `unlimited-svg-q8_0` (3.13 GB)
- `unlimited-svg-q8_0-bf16proj` — Q8_0 main weights with the higher-precision `mmproj-Unlimited-SVG-BF16.gguf` projector.
