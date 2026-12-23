---
sidebar_position: 4
title: Build and release
---

# Build and release

Releases are produced entirely by GitHub Actions using the built-in `GITHUB_TOKEN` (no personal token with `write:packages` needed). Pushing a `v*` tag triggers both workflows.

## Backend images — `.github/workflows/backend.yml`

`permissions: packages: write, contents: read`. Builds and publishes to `ghcr.io/shijianjs/localai-unlimited-svg`:

- `latest-cpu` from `backend/Dockerfile`
- `latest-gpu-nvidia-cuda-12` from `backend/Dockerfile.gpu.ci`

On failure or success, check the workflow run before pointing users at new tags. The `backends/generate.py` script produces two editions of the gallery/library indexes: `cn` references the NJU mirror (`ghcr.nju.edu.cn`) with `ghcr.io` as fallback, `intl` uses `ghcr.io` directly.

## Add-on release — `.github/workflows/addon.yml`

`permissions: contents: write`. Steps:

1. `npm ci`, `npm run typecheck`, `npm run build` in `addons/image-to-svg/ui`.
2. Checkout LocalAI at `LOCALAI_REF` for the Go build context.
3. `docker build --build-context "localai=localai-src" -f addons/image-to-svg/Dockerfile --output type=local,dest=addons/image-to-svg/dist` to produce the Linux/amd64 `image-to-svg` executable.
4. `python scripts/package_addon.py` to build `dist/addons/image-to-svg-<version>-linux-amd64.zip` with `zip-manifest.json`.
5. `python scripts/generate_addon_index.py --zip "$ZIP" --artifact-url "$ARTIFACT" --region both --out-dir dist/addons` to produce the two digest-pinned add-on library indexes (`addons-index-cn.yaml` and `addons-index-intl.yaml`).
6. `gh release create "$TAG"` and `gh release upload` the zip plus both indexes.

Users register `releases/latest/download/addons-index-cn.yaml` (China) or `addons-index-intl.yaml` (global) as an `addon` library source (or download the zip directly) — no local build.

## Documentation site — `.github/workflows/DeployDocs.yml`

Builds the Docusaurus site in `docs/` and publishes it to GitHub Pages with `permissions: pages: write, id-token: write`. `url` and `baseUrl` are injected from `actions/configure-pages`; both `en` and `zh-Hans` locales are built with local search indexes. One-time setup: repository Settings → Pages → Build and deployment → Source: **GitHub Actions**.

## Local verification

For local binaries you can rebuild the zip and refresh the index digest:

```bash
bash scripts/build_addon.sh
python scripts/package_addon.py
python scripts/generate_addon_index.py
```

The generated `dist/addons/*.yaml` files are development artifacts (gitignored); the released `addons-index-cn.yaml` and `addons-index-intl.yaml` live on the GitHub Release.
