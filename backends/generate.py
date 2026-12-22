#!/usr/bin/env python3
"""Generate LocalAI backend gallery + library entries for the patched engine.

The catalog has a meta backend (the alias the model configs point at) plus two
concrete backends: CPU and CUDA 12 GPU. The meta backend maps the host
capability to the matching concrete image, the same way the official
`llama-cpp` meta backend maps `default` -> `cpu-llama-cpp` and `nvidia` ->
`cuda12-llama-cpp`.

The default images are the ghcr.io release tags published by this repo's CI.
For local trials you can build the image yourself and pass --cpu-image /
--gpu-image, or keep using EXTERNAL_GRPC_BACKENDS with a mounted gRPC server
(the external backend takes precedence over the gallery URI at load time).
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backends" / "dist"

REGISTRY = "ghcr.io/shijianjs/localai-unlimited-svg"
# Avoid "amd" in the tag: LocalAI's IsBackendCompatible matches the substring
# "amd" (in name + uri) and would classify a CPU image as AMD/ROCm-only.
DEFAULT_CPU_IMAGE = f"{REGISTRY}:latest-cpu"
DEFAULT_GPU_IMAGE = f"{REGISTRY}:latest-gpu-nvidia-cuda-12"

META = "unlimited-svg"
CPU = "unlimited-svg-cpu"
GPU = "unlimited-svg-cuda12"

DESCRIPTION = (
    "Patched llama.cpp (llamacpp) gRPC backend with Unlimited-SVG support. "
    "Accepts a 2048x2048 padded image and returns SVG text via chat completions."
)
URLS = [
    "https://github.com/shijianjs/localai-unlimited-svg",
    "https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF",
]
BASE_TAGS = ["image-to-text", "svg", "vision", "gguf", "llama-cpp"]
CPU_TAGS = BASE_TAGS + ["cpu"]
GPU_TAGS = BASE_TAGS + ["gpu", "CUDA", "nvidia"]

# Capability keys follow LocalAI's pkg/system/capabilities.go vocabulary. Both
# nvidia and nvidia-cuda-12 resolve to the CUDA 12 image (the GPU Dockerfile
# links against libcudart.so.12 / libcublas.so.12); default serves CPU.
CAPABILITIES = {
    "default": CPU,
    "nvidia": GPU,
    "nvidia-cuda-12": GPU,
}


def validate_image(image: str) -> None:
    if "://" in image:
        raise SystemExit(f"--cpu-image/--gpu-image must be a plain OCI reference, got {image!r}")
    if ":latest-" not in image:
        raise SystemExit(
            f"the image must use a latest-* tag so LocalAI reads it as a release channel: {image!r}"
        )


def common(uid: str, description: str, tags: list[str]) -> dict:
    return {
        "id": uid,
        "name": uid,
        "alias": META,
        "kind": "backend",
        "schemaVersion": 1,
        "channel": "latest",
        "version": "0.0.0-latest",
        "description": description,
        "license": "mit",
        "urls": list(URLS),
        "tags": list(tags),
    }


def concrete(uid: str, image: str, description: str, tags: list[str]) -> dict:
    entry = common(uid, description, tags)
    entry["artifact"] = f"oci://{image}"
    # Moving trial tag; no digest pinned in the catalog yet.
    entry["mutable"] = True
    entry["os"] = "linux"
    entry["arch"] = "amd64"
    return entry


def gallery_entries(cpu_image: str, gpu_image: str) -> list[dict]:
    return [
        {
            "name": META,
            "alias": META,
            "license": "mit",
            "description": DESCRIPTION,
            "urls": list(URLS),
            "tags": list(BASE_TAGS),
            # Model configs declare backend: unlimited-svg. The meta backend
            # resolves that alias to the concrete backend for the host.
            "capabilities": dict(CAPABILITIES),
        },
        {
            "name": CPU,
            "alias": META,
            "license": "mit",
            "description": DESCRIPTION + " Concrete CPU-only image.",
            "urls": list(URLS),
            "tags": list(CPU_TAGS),
            "uri": f"oci://{cpu_image}",
        },
        {
            "name": GPU,
            "alias": META,
            "license": "mit",
            "description": DESCRIPTION + " Concrete CUDA 12 GPU image.",
            "urls": list(URLS),
            "tags": list(GPU_TAGS),
            "uri": f"oci://{gpu_image}",
        },
    ]


def library_entries(cpu_image: str, gpu_image: str) -> list[dict]:
    meta = common(META, DESCRIPTION, BASE_TAGS)
    meta["capabilities"] = dict(CAPABILITIES)
    return [
        meta,
        concrete(CPU, cpu_image, DESCRIPTION + " Concrete CPU-only image.", CPU_TAGS),
        concrete(GPU, gpu_image, DESCRIPTION + " Concrete CUDA 12 GPU image.", GPU_TAGS),
    ]


def dump(data: list[dict]) -> str:
    return yaml.safe_dump(
        data, allow_unicode=True, sort_keys=False, default_flow_style=False, width=120
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--cpu-image",
        default=os.environ.get("UNLIMITED_SVG_CPU_IMAGE", DEFAULT_CPU_IMAGE),
        help="plain OCI reference for the CPU backend image (default: %(default)s)",
    )
    parser.add_argument(
        "--gpu-image",
        default=os.environ.get("UNLIMITED_SVG_GPU_IMAGE", DEFAULT_GPU_IMAGE),
        help="plain OCI reference for the CUDA 12 backend image (default: %(default)s)",
    )
    parser.add_argument(
        "--image",
        default=None,
        help="alias for --cpu-image (backward compatibility)",
    )
    args = parser.parse_args()
    cpu_image = (args.image or args.cpu_image).removeprefix("oci://")
    gpu_image = args.gpu_image.removeprefix("oci://")
    validate_image(cpu_image)
    validate_image(gpu_image)

    OUT.mkdir(parents=True, exist_ok=True)
    gallery = gallery_entries(cpu_image, gpu_image)
    library = library_entries(cpu_image, gpu_image)

    header = (
        "# Generated by backends/generate.py. Do not edit by hand.\n"
        "# Images are published by .github/workflows/backend.yml; for local trials\n"
        "# use --cpu-image/--gpu-image or EXTERNAL_GRPC_BACKENDS.\n"
    )
    (OUT / "gallery.yaml").write_text(header + dump(gallery), encoding="utf-8", newline="\n")
    (OUT / "library.yaml").write_text(header + dump(library), encoding="utf-8", newline="\n")
    print(f"wrote {len(gallery)} gallery entries and {len(library)} library entries")
    print(f"  cpu: {cpu_image}")
    print(f"  gpu: {gpu_image}")


if __name__ == "__main__":
    main()
