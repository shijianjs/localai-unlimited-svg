---
sidebar_position: 2
title: Three-layer architecture
---

# Three-layer architecture

Each change should answer: *which extension layer does it land on, and what does it change for the end user?* Never cross the boundaries casually.

| Layer | Directory | Mechanism | Output |
| --- | --- | --- | --- |
| Engine | `backend/` | OCI image + gRPC Backend service | `grpc-server` image |
| Model | `models/`, `backends/` | gallery + library dual-format indexes | YAML indexes + `apply_sources.py` |
| UI | `addons/` | add-on UI + `sdk.core.fetch` | packaged zip + `addons-index-cn/intl.yaml` |

## Engine layer

Produces a **gRPC** service, not HTTP. `llama-server` (used by the local demo) speaks HTTP and cannot be mounted through `EXTERNAL_GRPC_BACKENDS`.

LocalAI's OCI backend installer unpacks the image root into `/backends/<name>/` and requires a flat layout: `/run.sh`, `/grpc-server.bin` and every non-glibc-core `.so` at the root. `backend/run.sh` sets `LD_LIBRARY_PATH` and execs `grpc-server.bin --addr <addr>`.

Backend gallery entries are split into a **meta** record (`unlimited-svg`, capabilities only) and **concrete** records (`unlimited-svg-cpu`, `unlimited-svg-cuda12`, each with an OCI URI). The main URI uses `ghcr.nju.edu.cn` with `ghcr.io` as a mirror. Image tags deliberately avoid the substring `amd` (`latest-cpu`, `latest-gpu-nvidia-cuda-12`), because LocalAI's capability matcher lowercases `name + uri` and treats `amd` as AMD-only.

## Model layer

Only declares which backend to use; no compilation. File URIs point at ModelScope, pinned by sha256. `config_file` / `configFile` must be a YAML mapping (`GalleryModel.ConfigFile` is `map[string]any`), never an escaped string.

The model config must set `template.use_tokenizer_template: true`, otherwise `mtmd_tokenize` fails with `number of media markers in text (0) does not match number of bitmaps (1)`. See `docs/examples/unlimited-svg-q5_k_m.yaml`.

`scripts/apply_sources.py` adds and enables only `unlimited-svg-*` sources; it never disables official sources.

## UI layer

Does not invent APIs: it calls `/v1/chat/completions` with `stream: true` and builds `data:image/svg+xml` locally. Do **not** try to make `/v1/images/generations` return SVG — both the server and Studio UI hard-code PNG.

A UI-only add-on still needs an executable; it uses LocalAI's official `pkg/addons/sdk/idle`. The zip must contain `zip-manifest.json` (per-file sha256 + size) or local-file install fails with `bad_manifest`.

The UI is TypeScript + retained-mode native DOM in a single shadow root:

- Code is organized by business semantics (`settings/`, `workspace/`, `history-view/`, `detail/`, `setup/`, `shared/`, `domain/`), not technical buckets like `css/` or `utils/`.
- Components are classes holding long-lived DOM nodes: fields hold references, named setters do local updates, cards are reused by id. No `innerHTML` for business markup, no state→render, no generic `render()/rebuild()`.
- Each `.css` is inlined as text by esbuild, turned into one lazy `CSSStyleSheet`, and adopted into the same shadow root. Static rules live in the sheet; inline styles are only for runtime values. Theming inherits only `--dk-*` custom properties from `:root`; primary button foreground is `--dk-on-accent`.
- React appears only at the `createAddon` mount bridge; the page does not consume `sdk.ui`.
- Semantic `<ish-*>` tags are registered via `defineIfMissing` (idempotent) for a readable DevTools tree. They are light-DOM containers; all styles still live in the one shadow root.
- Icons use `<iconify-icon>`, sized with `font-size`.

## Registry publishing contract

The add-on index (`addons-index-cn.yaml` / `addons-index-intl.yaml`) is a YAML block list of `catalog.Release` entries pinned by the zip's SHA256 (`digest`), with `artifact`, `os`, `arch`, `version`, `channel` and localized `ui` fields. The cn file proxies the zip through gh-proxy.com; the intl file links GitHub directly. Add-on entries cannot carry the backend-only `urls` field. Register the index URL as an `addon` library source and install from the catalog — see [Build and release](./build-and-release.md).
