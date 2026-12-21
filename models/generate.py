#!/usr/bin/env python3
"""Generate LocalAI gallery + library model indexes for Unlimited-SVG.

The model is image-text-to-text: input is a 2048x2048 image, output is SVG
text. Each model entry declares a main GGUF plus an mmproj, points at the
patched backend, and sets the vision modality flags LocalAI expects.

Source of truth for files/sha256: ModelScope API (pinned in QUANTS below).
No network access needed to regenerate.
"""
from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "models" / "dist"

MS_BASE = "https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF/resolve/master"
BACKEND = "unlimited-svg"  # alias registered from the patched gRPC server

# (name, main gguf, mmproj gguf, sha256 of main, sha256 of mmproj)
QUANTS = [
    ("q4_k_m", "Unlimited-SVG-Q4_K_M.gguf", "mmproj-Unlimited-SVG-Q8_0.gguf",
     "d03987db3187d1ccfd7dfe4da7b8520b976783c3c16db1fadb9f22cbc409dada",
     "e9f8ea91c5efd8a3c9c966632ecb167ad9c3243fa2abb339e56b219a90390253"),
    ("q5_k_m", "Unlimited-SVG-Q5_K_M.gguf", "mmproj-Unlimited-SVG-Q8_0.gguf",
     "9f0fac8babd1f08ef6fec50e78f5d7d3d1dbc40f2f38f2de2a354eab5d20cfd9",
     "e9f8ea91c5efd8a3c9c966632ecb167ad9c3243fa2abb339e56b219a90390253"),
    ("q8_0", "Unlimited-SVG-Q8_0.gguf", "mmproj-Unlimited-SVG-Q8_0.gguf",
     "a47f8708d3c2c3a1f66a028143d87d03d3a0a518e0c79516fe7ed31e66553843",
     "e9f8ea91c5efd8a3c9c966632ecb167ad9c3243fa2abb339e56b219a90390253"),
]


def config_body(main: str, mmproj: str) -> dict:
    """The model config map, inlined as a YAML map (not a quoted string).

    LocalAI's GalleryModel.ConfigFile is map[string]any. A quoted string with
    escaped newlines fails to unmarshal and makes the whole model source unusable.
    """
    return {
        "backend": BACKEND,
        "context_size": 32768,
        "mmproj": mmproj,
        "parameters": {"model": main},
        "known_input_modalities": ["text", "image"],
        "known_usecases": ["chat", "vision"],
        "temperature": 0,
        # The local demo passes --jinja; the GGUF carries the deepseek-ocr
        # chat template. Without this the prompt shape drifts from the demo.
        "options": ["use_jinja:true"],
        # Critical: LocalAI's default template emits no <image> media marker.
        # mtmd_tokenize then fails with "number of media markers in text (0)
        # does not match number of bitmaps (1)". Delegate to the GGUF template.
        "template": {"use_tokenizer_template": True},
    }


def gallery_entry(name: str, main: str, mmproj: str, main_sha: str, mmproj_sha: str) -> dict:
    return {
        "name": f"unlimited-svg-{name}",
        "description": "Image-to-SVG model (Unlimited-SVG GGUF). Needs the patched llama-cpp backend and a 2048x2048 padded input image.",
        "license": "mit",
        "urls": ["https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF"],
        "tags": ["image-to-text", "svg", "vision", "gguf", "llama-cpp"],
        "config_file": config_body(main, mmproj),
        "files": [
            {"filename": main, "sha256": main_sha, "uri": f"{MS_BASE}/{main}"},
            {"filename": mmproj, "sha256": mmproj_sha, "uri": f"{MS_BASE}/{mmproj}"},
        ],
        "overrides": {
            "backend": BACKEND,
            "context_size": 32768,
            "mmproj": mmproj,
            "known_input_modalities": ["text", "image"],
            "known_usecases": ["chat", "vision"],
        },
    }


def library_entry(name: str, main: str, mmproj: str, main_sha: str, mmproj_sha: str) -> dict:
    return {
        "name": f"unlimited-svg-{name}",
        "description": "Image-to-SVG model (Unlimited-SVG GGUF). Needs the patched llama-cpp backend and a 2048x2048 padded input image.",
        "license": "mit",
        "urls": ["https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF"],
        "tags": ["image-to-text", "svg", "vision", "gguf", "llama-cpp"],
        "model": {
            "configFile": config_body(main, mmproj),
            "files": [
                {"filename": main, "sha256": main_sha, "uri": f"{MS_BASE}/{main}"},
                {"filename": mmproj, "sha256": mmproj_sha, "uri": f"{MS_BASE}/{mmproj}"},
            ],
            "overrides": {
                "backend": BACKEND,
                "context_size": 32768,
                "mmproj": mmproj,
                "known_input_modalities": ["text", "image"],
                "known_usecases": ["chat", "vision"],
            },
        },
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    gallery = [gallery_entry(*q) for q in QUANTS]
    library = [library_entry(*q) for q in QUANTS]

    dump = lambda data: yaml.safe_dump(data, allow_unicode=True, sort_keys=False,
                                       default_flow_style=False, width=120)
    (OUT / "gallery.yaml").write_text(
        "# Gallery format: add as a model source via /api/library/sources\n"
        + dump(gallery),
        encoding="utf-8", newline="\n",
    )
    (OUT / "library.yaml").write_text(
        "# Library format: add as a model source via /api/library/sources\n"
        + dump(library),
        encoding="utf-8", newline="\n",
    )
    print(f"wrote {len(gallery)} gallery entries and {len(library)} library entries")


if __name__ == "__main__":
    main()
