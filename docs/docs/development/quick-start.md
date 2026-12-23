---
sidebar_position: 1
title: Quick start
---

# Quick start (contributors)

The repository is split by the three extension layers, plus the generator scripts and verification notes:

```
backend/    patched llama.cpp gRPC server: Dockerfile, CUDA variant, patches, build script
models/     model registry generator + gallery/library YAML indexes
backends/   backend registry generator + gallery/library YAML indexes
addons/     "Image to SVG" add-on: manifest, Go idle executable, TypeScript UI, packager
scripts/    apply_sources, install_addon, package_addon, generate_addon_index, verify_e2e
tests/      Python unittest suite for the generated registries
docs/       this site plus in-repo addon.md / registry.md / verification.md
```

## Validate the registries

```bash
python models/generate.py      # --region both by default -> models/dist/{cn,intl}/
python backends/generate.py    # -> backends/dist/{cn,intl}/
python -m unittest discover -s tests -v
```

## Build the add-on UI

```bash
cd addons/image-to-svg/ui
npm ci
npm run typecheck
npm run build
```

`build.mjs` bundles `index.ts` with esbuild, inlines every component `.css` as text, and refuses any bundle that imports `react` or calls `require()`. React is used only in the `createAddon` mount bridge.

## Package and install locally

```bash
bash scripts/build_addon.sh
python scripts/install_addon.py --url http://localhost:6547
# open http://localhost:6547/app/addons/image-to-svg/convert
```

## End-to-end check

```bash
PYTHONPATH=/path/to/unlimited-svg-local \
  python scripts/verify_e2e.py \
  --url http://localhost:6547 \
  --image /path/to/input.png \
  --out output.svg
```

See [Architecture](./architecture.md) for the layer boundaries and [Verification](./verification.md) for what has been proven end to end.
