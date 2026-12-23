---
sidebar_position: 4
title: Practical workflows
---

# Practical workflows

Generating a whole complex logo in one shot often gets the overall composition right but leaves one small region off — a chip's pins, a mascot's face, a stray curve. Regenerating the entire image to fix one detail wastes tokens and can break the parts you already like. A more reliable approach is **local rework**: re-generate just the imperfect patch, compare several attempts side by side, then assemble the best SVG in a vector editor.

## Local rework with clipboard paste

```mermaid
flowchart LR
  A[Generate full image once] --> B[Find the weak region]
  B --> C[Crop just that region + a little context]
  C --> D[Paste with Ctrl+V / ⌘V]
  D --> E[Generate several attempts, tuning parameters]
  E --> F[Compare attempts in History, pick the best]
  F --> G[Download SVG and refine / splice in Inkscape]
```

1. **Generate the full image once** to get the overall SVG skeleton. Don't aim for perfection on the first pass.
2. **Locate the weak patch** in the live preview or detail dialog — e.g. the chip pins or the mascot's hands in the example below.
3. **Crop a small screenshot of just that region**, including a little surrounding context so the model can see the boundaries. Any screenshot tool works (Snipaste, Windows Snipping Tool, macOS screenshot, etc.).
4. **Paste it into the add-on** with `Ctrl+V` (`⌘V` on Mac), or click **Paste image** in the toolbar. No need to save the screenshot to disk first — the paste becomes a work item named `paste-<timestamp>.png` and goes through the same browser preprocessing as an uploaded file.
5. **Generate several attempts on that one patch.** Click **Generate SVG** repeatedly, varying `temperature` (lower for steadier linework, higher for more variety). Each finished attempt is archived in **History** as `T1`, `T2`, `T3`, `T4`…
6. **Compare the attempts in History.** Cards for the same input sit together, so you can eyeball the differences — circle the region that changed in your head, and pick the attempt whose detail matches best. Use **Add to workspace** to iterate further on a winner, or **Download SVG** to take it out.
7. **Assemble and refine in Inkscape** (or Illustrator / Figma): open the downloaded SVG, keep the vector path that turned out best, and splice it back into the main artwork. Vector output means you can nudge an anchor point or fix a color directly — often faster than another ten generations.

## Why this works

| Concern | Why local rework helps |
| --- | --- |
| One detail ruins the whole image | Only the crop is re-run; the good parts of the full SVG stay untouched |
| Wasted tokens / slow retries | A small crop preprocesses and generates faster than the full picture |
| Model drifts between runs | History keeps every attempt for the same input side by side so you can pick the best rather than hope |
| Pixel-perfect finish | The model produces an editable vector draft; a vector editor does the final precise control |

## Tips

- **Keep a little context in the crop.** A patch with a few pixels of surrounding shape helps the model align edges; an overly tight crop can lose the sense of the whole symbol.
- **Change one parameter at a time.** Vary `temperature` across attempts while keeping the model and the crop fixed, so differences in History are attributable.
- **Reuse winning attempts.** History survives reloads (IndexedDB) and is never re-run by **Batch generate**. **Add to workspace** brings an old image or attempt back for another round.
- **Originals never leave the browser.** Crops, pasted screenshots and their preprocessing stay local; only the prepared input is sent to the model.
- **Paste only intercepts image data.** Pressing `Ctrl+V` for plain text on the Work tab is unaffected, and pasting on other tabs won't add a work item.

## Where to go next

- [Using the add-on](./using.md) — toolbar, parameters, streaming, replay and history.
- [Installation](./installation.md) — install the add-on, initialize registries, install the backend.
