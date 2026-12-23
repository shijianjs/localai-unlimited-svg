---
sidebar_position: 5
title: Verification
---

# Verification highlights

The full play-by-play log lives in `docs/verification.md` in the repository. The milestones below are what actually ran end to end.

## Inference and preprocessing

- **Browser preprocessing == Pillow**: `max diff 0`, 0 differing pixels against `unlimited_svg.prepare_image`.
- **Real inference** (input image → patched gRPC backend → SVG): HTTP 200, 57 569 chars of SVG in 53.9 s on GPU, 9 066 MiB VRAM.
- **GGML_NATIVE=OFF**: bisected the CI GPU image EOF down to `libggml-cpu.so` compiled with `-march=native` (SIGILL on a different CPU); fixed, CI run `51069658743` all green and E2E passed.
- **CPU/GPU OCI images** from flat `run.sh` layout install into `/backends` and appear in "Installed"; removing `EXTERNAL_GRPC_BACKENDS` is required so it does not shadow them.

## UI

- Native retained-mode DOM in a shadow root with `adoptedStyleSheets`, `<ish-*>` semantic tags, `<iconify-icon>` icons, primary buttons on `--dk-on-accent`.
- Detail dialog 1280×824, close button top-right (18 px from edge), compare panes 592×592, Escape closes.
- Card action rows stay single-line: first labelled button + icon-only peers with `title`/`aria-label`.
- Empty-state button icon inherits `--dk-on-accent`; only the standalone illustration uses `--dk-muted`.
- Bilingual strings throughout, region-aware URLs, Setup tab registers model/backend sources.

## Tests

```bash
python -m unittest discover -s tests -v   # 11 registry tests OK
cd addons/image-to-svg/ui && npm run typecheck && npm run build
```

See `docs/verification.md` and `docs/addon.md` for the detailed records.
