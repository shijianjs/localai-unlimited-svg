---
sidebar_position: 2
title: 安装
---

# 安装

所有产物都在 GitHub 上现成提供：插件 Release zip、按 sha256 固定的插件库索引、模型/后端 YAML 索引，以及 CPU/GPU OCI 镜像。**不需要**自己编译 llama.cpp 或构建 Docker 镜像。

## 区域与地址

| 资源 | 中国大陆（中文界面默认） | 国际（英文界面） |
| --- | --- | --- |
| 模型 / 后端 YAML | `https://gh-proxy.com/https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main/...` | `https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main/...` |
| 插件库索引 | `https://gh-proxy.com/https://github.com/shijianjs/localai-unlimited-svg/releases/latest/download/addons-index.yaml` | `https://github.com/shijianjs/localai-unlimited-svg/releases/latest/download/addons-index.yaml` |
| 后端 OCI 镜像 | `ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:...` | `ghcr.io/shijianjs/localai-unlimited-svg:...` |
| 模型权重 | ModelScope | Hugging Face |

插件「初始化」页会根据界面语言自动选对索引。

## 1. 安装插件

**方式 A — 用现成 zip（最简单）：**

1. 从[最新 Release](https://github.com/shijianjs/localai-unlimited-svg/releases/latest) 下载 `image-to-svg-0.1.0-linux-amd64.zip`。
2. 在 LocalAI 打开「附加组件 → 从文件安装」，上传 zip。

**方式 B — 用注册表 URL（推荐，方便升级）：**

把插件库索引注册为 `addon` 类型的 library source，再从附加组件目录一键安装「Image to SVG」。索引按 zip 的 SHA256 固定，升级时自动校验。

命令行对运行中的 LocalAI 安装：

```bash
python scripts/install_addon.py --url http://localhost:6547
# 或指定已下载的 Release zip：
python scripts/install_addon.py --zip dist/addons/image-to-svg-0.1.0-linux-amd64.zip
```

若 LocalAI 未开启登录、并因 `no_auth` 拒绝安装插件，临时加 `LOCALAI_ADDON_HOST_UI_GRANTS_WITHOUT_AUTH=true` 启动，装好后再去掉该变量重启。

## 2. 初始化注册表

打开 `http://localhost:6547/app/addons/image-to-svg/convert`，切到「初始化」标签页，点「一键初始化」：它会把模型和后端索引注册为 library source（与 `scripts/apply_sources.py` 等价），然后提示重启 LocalAI。

LocalAI 在启动时捕获模型/后端 gallery 列表，所以必须重启后新条目才会出现。也可以命令行执行：

```bash
python scripts/apply_sources.py --url http://localhost:6547 --dry-run
python scripts/apply_sources.py --url http://localhost:6547
# 重启 LocalAI
```

library 格式加 `--format library`；若走 `EXTERNAL_GRPC_BACKENDS` 则加 `--no-backends`。

## 3. 安装推理引擎

在「后端 → 可用」安装其一：

- `unlimited-svg-cuda12` — NVIDIA GPU（`ghcr.nju.edu.cn/...:latest-gpu-nvidia-cuda-12`）
- `unlimited-svg-cpu` — CPU（`ghcr.nju.edu.cn/...:latest-cpu`）

镜像根是 flat 布局（`/run.sh` + `/grpc-server.bin` + 所有 `.so`），符合 LocalAI OCI 后端契约，安装后进入「已安装」并可直接推理。若之前设过 `EXTERNAL_GRPC_BACKENDS`，请去掉——它优先于 gallery URI，会盖掉已安装后端。

## 4. 生成第一张 SVG

回到插件，选 `unlimited-svg-q5_k_m`（或其它 `unlimited-svg-*` 模型），上传图片，点「生成 SVG」。详见[使用插件](./using.md)。

官方 [Xylolabs/Unlimited-SVG-GGUF](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF) 的 5 个主量化全部已注册，默认搭配推荐的 `mmproj-Unlimited-SVG-Q8_0.gguf` 投影权重（从小到大）：

- `unlimited-svg-iq4_xs`（1.64 GB）· `unlimited-svg-q4_k_m`（1.95 GB）· `unlimited-svg-q5_k_m`（2.22 GB）· `unlimited-svg-q6_k`（2.61 GB）· `unlimited-svg-q8_0`（3.13 GB）
- `unlimited-svg-q8_0-bf16proj` — Q8_0 主权重 + 更高精度的 `mmproj-Unlimited-SVG-BF16.gguf` 投影权重。
