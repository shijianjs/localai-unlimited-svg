---
sidebar_position: 4
title: 构建与发版
---

# 构建与发版

所有 Release 由 GitHub Actions 用内置 `GITHUB_TOKEN` 产出（无需个人 `write:packages` token）。推 `v*` tag 同时触发两个 workflow。

## 后端镜像 — `.github/workflows/backend.yml`

`permissions: packages: write, contents: read`。构建并推送到 `ghcr.io/shijianjs/localai-unlimited-svg`：

- `latest-cpu`（`backend/Dockerfile`）
- `latest-gpu-nvidia-cuda-12`（`backend/Dockerfile.gpu.ci`）

`backends/generate.py` 生成 cn/intl 两版 gallery/library 索引：`cn` 主 URI 指向南大镜像 `ghcr.nju.edu.cn`、`ghcr.io` 作 mirror；`intl` 直接用 `ghcr.io`。

## 插件 Release — `.github/workflows/addon.yml`

`permissions: contents: write`。步骤：

1. 在 `addons/image-to-svg/ui` 执行 `npm ci`、`npm run typecheck`、`npm run build`；
2. checkout LocalAI 的 `LOCALAI_REF` 作为 Go 构建上下文；
3. `docker build --build-context "localai=localai-src" -f addons/image-to-svg/Dockerfile --output type=local,dest=addons/image-to-svg/dist` 产出 Linux/amd64 的 `image-to-svg` 可执行文件；
4. `python scripts/package_addon.py` 打包 `dist/addons/image-to-svg-<version>-linux-amd64.zip`（含 `zip-manifest.json`）；
5. `python scripts/generate_addon_index.py --zip "$ZIP" --artifact-url "$ARTIFACT" --region both --out-dir dist/addons` 生成按 sha256 固定的两份插件库索引（`addons-index-cn.yaml` 与 `addons-index-intl.yaml`）；
6. `gh release create "$TAG"` 并把 zip 与两份索引上传到 Release。

用户把 `releases/latest/download/addons-index-cn.yaml`（国内）或 `addons-index-intl.yaml`（国外）注册为 `addon` library source（或直接下载 zip）——无需本地构建。

## 文档站 — `.github/workflows/DeployDocs.yml`

构建 `docs/` 下的 Docusaurus 站点并发布到 GitHub Pages，`permissions: pages: write, id-token: write`。`url` / `baseUrl` 由 `actions/configure-pages` 注入，同时构建 `en` 与 `zh-Hans` 两个语言及本地搜索索引。一次性设置：仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。

## 本地重建

```bash
bash scripts/build_addon.sh
python scripts/package_addon.py
python scripts/generate_addon_index.py
```

生成的 `dist/addons/*.yaml` 是开发产物（已 gitignore）；正式发布的 `addons-index-cn.yaml` 与 `addons-index-intl.yaml` 挂在 GitHub Release 上。
