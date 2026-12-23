---
sidebar_position: 3
title: Using the add-on
---

# Using the add-on

Open `http://localhost:6547/app/addons/image-to-svg/convert`. The page has three tabs: **Work**, **History** and **Setup**.

## Work

- **Add images**: click the toolbar button or the dashed empty-state box, drag and drop image files anywhere on the page, or press `Ctrl+V` (`⌘V` on Mac) to paste a screenshot from the clipboard (the toolbar's **Paste image** button does the same). This is handy for retrying a small region of a generated SVG: crop just that area, paste it in, generate, then download the SVG and refine it in Inkscape or similar. Pasted screenshots are auto-named `paste-<timestamp>.png`; images are preprocessed in the browser to a 2048×2048 gray-padded input (matching the official recipe); originals never leave the browser.
- **Generation parameters**: pick a model and tune `temperature` (default 0.5), `top_p`, `top_k`, `max_tokens`. Hover the info icons for explanations.
- **Generate**: each card has a primary **Generate SVG** button. Click it repeatedly on the same image to try different parameters; **Batch generate** runs every prepared image in sequence. **Cancel** stops the current run.
- **Streaming preview**: output is drawn live as SVG chunks arrive.
- **Attempt actions**: each finished attempt offers replay, copy SVG and download SVG. Click the preview image to open the detail dialog.

## Detail dialog

Four tabs, each with its own actions:

| Tab | Shows |
| --- | --- |
| Preview | Full SVG plus info chips (elapsed, model, time, token usage) |
| Compare | Original input vs generated SVG side by side, with original download |
| Source | Raw SVG source, copy and download |
| Replay | Frame-by-frame playback of the drawing process, with play/pause, restart and scrub |

Close with the top-right button or `Escape`.

## History

Every finished SVG is archived in IndexedDB, so it survives reloads and is never re-run by **Batch generate**. **Add to workspace** brings an old image back to try new parameters; other card actions download the SVG or delete the record. **Clear history** removes all archived records (it does not touch the workspace).

## Setup

See [Installation → Initialize the registries](./installation.md#2-initialize-the-registries). It has a **Use China mirror sources** checkbox (cn/intl edition), shows the current edition, the list of `unlimited-svg-*` library sources with enabled status, a one-click **Initialize now** button, a refresh button, an operation log, and links to the edition's add-on registry URL and GitHub Release.

## Language

Use the language button in the header to switch between 简体中文 and English. The choice is persisted and the page reloads; history is preserved.

## Next

See [Practical workflows](./practices.md) for a local-rework workflow: paste a screenshot of one weak region, compare several attempts in History, and refine the winning SVG in Inkscape.
