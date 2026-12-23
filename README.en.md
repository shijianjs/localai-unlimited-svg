<div align="center">
  <img src="assets/logo.svg" alt="localai-unlimited-svg" width="120" />
</div>

# localai-unlimited-svg

English | [简体中文](README.md)

Make [Unlimited-SVG](https://huggingface.co/Xylolabs/Unlimited-SVG-GGUF) work out of the box in [LocalAI](https://github.com/mudler/LocalAI): a proper project connecting all three extension layers — inference engine, model registry, and UI add-on — with prebuilt GitHub Release binaries and registry URLs, no local compilation required. All three registries (models, backends, add-ons) are generated as two separate editions — China (ModelScope / NJU ghcr / gh-proxy, Chinese comments) and global (Hugging Face / ghcr.io / GitHub, English comments) — never mixed; the add-on's Setup tab has a "Use China mirror sources" checkbox to switch.

## What it does

Upload an image in the "Image to SVG" add-on and turn it into SVG with Unlimited-SVG:

- Tune sampling parameters, repeat trials on one image, or batch several images at once;
- Stream live preview, replay the drawing, compare with the original, inspect source, download, and browse persistent history (survives reloads);
- A built-in **Setup** tab registers the engine and model indexes with one click — no manual config editing.

## Quick start

1. **Install the add-on**: download the prebuilt `image-to-svg-0.1.2-linux-amd64.zip` from the [GitHub Release](https://github.com/shijianjs/localai-unlimited-svg/releases/latest) and upload it via LocalAI "Add-ons → Install from file"; or register
   `https://github.com/shijianjs/localai-unlimited-svg/releases/latest/download/addons-index-intl.yaml`
   (China: `addons-index-cn.yaml` via gh-proxy) as an addon library source and install "Image to SVG" from the catalog.
2. **Initialize**: open [http://localhost:6547/app/addons/image-to-svg/convert](http://localhost:6547/app/addons/image-to-svg/convert), switch to the **Setup** tab, check the **Use China mirror sources** box if appropriate, click **Initialize now**, then restart LocalAI.
3. **Install the engine and generate**: under "Backends → Available" install `unlimited-svg-cuda12` (NVIDIA) or `unlimited-svg-cpu` (global edition pulls from `ghcr.io`), then pick `unlimited-svg-q5_k_m` in the add-on and generate.

Full steps, region-specific URLs and CLI installation are in the [User Guide](https://shijianjs.github.io/localai-unlimited-svg/docs/user-guide/installation).

## Documentation

- [User Guide](https://shijianjs.github.io/localai-unlimited-svg/docs/intro) — install, use, initialize
- [Development Guide](https://shijianjs.github.io/localai-unlimited-svg/docs/development/quick-start) — three-layer architecture, patch rationale, build & release, verification
- In-repo notes: [docs/registry.md](docs/registry.md), [docs/addon.md](docs/addon.md), [docs/verification.md](docs/verification.md)

## Related

- Mainland-China index mirror: [localai-cn-sources](https://github.com/shijianjs/localai-cn-sources)
- Model repo: [Xylolabs/Unlimited-SVG-GGUF](https://huggingface.co/Xylolabs/Unlimited-SVG-GGUF)

## License

MIT
