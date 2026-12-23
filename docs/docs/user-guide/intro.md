---
sidebar_position: 1
slug: /intro
title: Introduction
---

# What is localai-unlimited-svg?

It makes [Unlimited-SVG](https://huggingface.co/Xylolabs/Unlimited-SVG-GGUF) work inside [LocalAI](https://github.com/mudler/LocalAI) as a first-class add-on: upload a picture and get an SVG back, without leaving LocalAI's UI or building anything from source.

Unlimited-SVG is an image-to-SVG model built on a modified `llama.cpp`. Upstream LocalAI cannot load its `unlimitedsvg` projector, so this project supplies a patched inference engine, declares the models in LocalAI's registry format, and adds an "Image to SVG" UI add-on that ties them together.

## Three layers

| Layer | What this project ships | How LocalAI uses it |
| --- | --- | --- |
| Inference engine | Patched llama.cpp `grpc-server` in CPU and CUDA 12 OCI images | Install from **Backends → Available**, or via `EXTERNAL_GRPC_BACKENDS` |
| Model registry | Gallery + library indexes for all 5 official quantizations (plus a BF16-projector variant), cn + intl editions | Registered as library sources (one click in the add-on's Setup tab) |
| UI add-on | `image-to-svg` add-on (retained-mode, bilingual) | Install the Release zip or register `addons-index-cn/intl.yaml` |

## Features

- Upload one or more images, tune temperature / top_p / top_k / max_tokens, repeat trials on the same image, or batch generate.
- Live streaming preview as the SVG is drawn, plus replay of the drawing sequence.
- Detail dialog with four tabs: Preview, Compare (original vs SVG), Source, Replay.
- Persistent history in IndexedDB: finished SVGs survive reloads and are not re-run by batch generation.
- One-click **Setup** tab that registers the engine and model indexes for the current region (mainland China or global).
- Bilingual UI; Chinese defaults to mainland-China-reachable mirrors.

## Where to go next

- [Installation](./installation.md) — install the add-on, initialize registries, install the backend.
- [Using the add-on](./using.md) — workspace, parameters, streaming, replay and history.
- [Practical workflows](./practices.md) — local rework by pasting a screenshot, comparing attempts and refining the SVG in Inkscape.
- [Development guide](../development/quick-start.md) — architecture, patch details, build and release.
