#!/usr/bin/env python3
"""End-to-end check: padded image -> LocalAI chat completions -> SVG text.

Run with an environment that has Pillow + requests + the local demo's
``unlimited_svg.prepare_image`` available, e.g.:

    S:/workspace/software/unlimited-svg-local/.venv/Scripts/python.exe \
        scripts/verify_e2e.py \
        --image S:/workspace/software/unlimited-svg-local/data/uploads/kmp-duckdb-logo.png
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import sys
import tempfile
import time
from pathlib import Path

SVG_RE = re.compile(r"<svg\b.*?</svg>", re.DOTALL | re.IGNORECASE)
PROMPT_TEXT = " SVG:"


def data_url(path: Path) -> str:
    raw = path.read_bytes()
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif raw[:3] == b"\xff\xd8\xff":
        mime = "image/jpeg"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        mime = "application/octet-stream"
    return f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:6547")
    parser.add_argument("--model", default="unlimited-svg-q5_k_m")
    parser.add_argument("--image", required=True)
    parser.add_argument("--max-tokens", type=int, default=16384)
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    try:
        import requests
        from unlimited_svg import prepare_image
    except ImportError as exc:
        print(f"missing dependency: {exc}", file=sys.stderr)
        return 2

    image = Path(args.image).resolve()
    if not image.is_file():
        print(f"image not found: {image}", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="usvg-e2e-") as td:
        prepared = prepare_image(image, Path(td) / "prepared.png")
        print(f"prepared image: {prepared} (2048x2048 expected)")

        payload = {
            "model": args.model,
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": data_url(prepared)}},
                    {"type": "text", "text": PROMPT_TEXT},
                ],
            }],
            "temperature": args.temperature,
            "max_tokens": args.max_tokens,
            "stream": False,
        }

        started = time.perf_counter()
        resp = requests.post(args.url.rstrip("/") + "/v1/chat/completions",
                             json=payload, timeout=(20, 1800))
        elapsed = time.perf_counter() - started
        print(f"HTTP {resp.status_code} in {elapsed:.1f}s")
        if resp.status_code != 200:
            print(resp.text[:2000], file=sys.stderr)
            return 1

        body = resp.json()
        text = body.get("choices", [{}])[0].get("message", {}).get("content", "") or ""
        usage = body.get("usage", {})
        print(f"completion chars: {len(text)} usage: {json.dumps(usage, ensure_ascii=False)}")

        match = SVG_RE.search(text)
        if not match:
            print("NO SVG FOUND. first 1000 chars:", file=sys.stderr)
            print(text[:1000], file=sys.stderr)
            return 1

        svg = match.group()
        print(f"SVG found: {len(svg)} chars")
        if args.out:
            out = Path(args.out).resolve()
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(svg, encoding="utf-8", newline="\n")
            print(f"wrote {out}")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
