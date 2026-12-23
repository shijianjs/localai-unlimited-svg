#!/usr/bin/env python3
"""Structural tests for the generated LocalAI registry files (cn + intl)."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]

MODEL_NAMES = [
    "unlimited-svg-iq4_xs",
    "unlimited-svg-q4_k_m",
    "unlimited-svg-q5_k_m",
    "unlimited-svg-q6_k",
    "unlimited-svg-q8_0",
    "unlimited-svg-q8_0-bf16proj",
]

MODEL_BASES = {
    "cn": "https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF/resolve/master",
    "intl": "https://huggingface.co/Xylolabs/Unlimited-SVG-GGUF/resolve/main",
}

MODEL_URLS = {
    "cn": "https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF",
    "intl": "https://huggingface.co/Xylolabs/Unlimited-SVG-GGUF",
}


def load_module(name: str, rel: str):
    path = ROOT / rel
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_yaml(rel: str):
    return yaml.safe_load((ROOT / rel).read_text(encoding="utf-8"))


def load_text(rel: str):
    return (ROOT / rel).read_text(encoding="utf-8")


class ModelRegistryTests(unittest.TestCase):
    def test_gallery_entries_for_both_regions(self):
        for region in ("cn", "intl"):
            with self.subTest(region=region):
                entries = load_yaml(f"models/dist/{region}/gallery.yaml")
                self.assertEqual(len(entries), 6)
                self.assertEqual([e["name"] for e in entries], MODEL_NAMES)
                header = "\n".join(load_text(f"models/dist/{region}/gallery.yaml").splitlines()[:2])
                if region == "cn":
                    self.assertIn("国内版", header)
                    self.assertIn("图像转 SVG", entries[0]["description"])
                else:
                    self.assertIn("Global edition", header)
                    self.assertIn("Image-to-SVG", entries[0]["description"])
                for entry in entries:
                    self.assertEqual(entry["urls"], [MODEL_URLS[region]])
                    cfg = entry["config_file"]
                    self.assertIsInstance(cfg, dict, "LocalAI GalleryModel.ConfigFile must be a map")
                    self.assertEqual(cfg["backend"], "unlimited-svg")
                    self.assertEqual(cfg["context_size"], 32768)
                    self.assertIn(cfg["mmproj"],
                                  ("mmproj-Unlimited-SVG-Q8_0.gguf", "mmproj-Unlimited-SVG-BF16.gguf"))
                    self.assertEqual(cfg["options"], ["use_jinja:true"])
                    self.assertEqual(cfg["template"], {"use_tokenizer_template": True})
                    self.assertEqual(cfg["known_input_modalities"], ["text", "image"])
                    self.assertEqual(cfg["known_usecases"], ["chat", "vision"])
                    self.assertEqual(len(entry["files"]), 2)
                    for f in entry["files"]:
                        self.assertTrue(f["uri"].startswith(MODEL_BASES[region] + "/"))
                        self.assertRegex(f["sha256"], r"^[0-9a-f]{64}$")
                bf16 = entries[-1]
                self.assertEqual(bf16["config_file"]["mmproj"], "mmproj-Unlimited-SVG-BF16.gguf")
                self.assertEqual(
                    bf16["files"][1]["sha256"],
                    "b2dbddb377e0da59512e471fa47851b0da8a4e684be088a2079146b2527831d8",
                )

    def test_library_entries_for_both_regions(self):
        for region in ("cn", "intl"):
            with self.subTest(region=region):
                entries = load_yaml(f"models/dist/{region}/library.yaml")
                self.assertEqual(len(entries), 6)
                for entry in entries:
                    self.assertEqual(entry["urls"], [MODEL_URLS[region]])
                    cfg = entry["model"]["configFile"]
                    self.assertIsInstance(cfg, dict)
                    self.assertEqual(cfg["backend"], "unlimited-svg")
                    self.assertEqual(cfg["template"], {"use_tokenizer_template": True})
                    self.assertEqual(entry["model"]["overrides"]["backend"], "unlimited-svg")
                    for f in entry["model"]["files"]:
                        self.assertTrue(f["uri"].startswith(MODEL_BASES[region] + "/"))

    def test_sha256_identical_between_regions(self):
        for fmt in ("gallery", "library"):
            cn = load_yaml(f"models/dist/cn/{fmt}.yaml")
            intl = load_yaml(f"models/dist/intl/{fmt}.yaml")
            for a, b in zip(cn, intl):
                fa = a["files"] if fmt == "gallery" else a["model"]["files"]
                fb = b["files"] if fmt == "gallery" else b["model"]["files"]
                self.assertEqual([f["sha256"] for f in fa], [f["sha256"] for f in fb])
                self.assertEqual([f["filename"] for f in fa], [f["filename"] for f in fb])


class BackendRegistryTests(unittest.TestCase):
    EXPECT_CAPABILITIES = {
        "default": "unlimited-svg-cpu",
        "nvidia": "unlimited-svg-cuda12",
        "nvidia-cuda-12": "unlimited-svg-cuda12",
    }
    CN_PRIMARY = "oci://ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:"
    INTL_PRIMARY = "oci://ghcr.io/shijianjs/localai-unlimited-svg:"

    def test_gallery_has_meta_cpu_and_gpu_backends(self):
        for region in ("cn", "intl"):
            with self.subTest(region=region):
                entries = load_yaml(f"backends/dist/{region}/gallery.yaml")
                self.assertEqual(len(entries), 3)
                meta, cpu, gpu = entries
                self.assertEqual(meta["name"], "unlimited-svg")
                self.assertEqual(meta["capabilities"], self.EXPECT_CAPABILITIES)
                self.assertNotIn("uri", meta)
                self.assertEqual(cpu["name"], "unlimited-svg-cpu")
                self.assertEqual(cpu["alias"], "unlimited-svg")
                self.assertEqual(gpu["name"], "unlimited-svg-cuda12")
                self.assertEqual(gpu["alias"], "unlimited-svg")
                self.assertIn("CUDA", gpu["tags"])
                primary = self.CN_PRIMARY if region == "cn" else self.INTL_PRIMARY
                mirror = self.INTL_PRIMARY if region == "cn" else None
                for concrete in (cpu, gpu):
                    self.assertTrue(concrete["uri"].startswith(primary))
                    self.assertRegex(concrete["uri"], r":latest-[a-z0-9._-]+$")
                    self.assertNotIn("amd", concrete["uri"])
                    if mirror:
                        self.assertEqual(concrete["mirrors"], [mirror + concrete["uri"].split(":")[-1]])
                    else:
                        self.assertNotIn("mirrors", concrete)
                self.assertNotEqual(cpu["uri"], gpu["uri"])
                self.assertEqual(meta["urls"][1], MODEL_URLS[region])
                header = "\n".join(load_text(f"backends/dist/{region}/gallery.yaml").splitlines()[:2])
                self.assertIn("国内版" if region == "cn" else "Global edition", header)

    def test_library_entries_are_valid_catalog_releases(self):
        for region in ("cn", "intl"):
            with self.subTest(region=region):
                entries = load_yaml(f"backends/dist/{region}/library.yaml")
                self.assertEqual(len(entries), 3)
                meta, cpu, gpu = entries
                self.assertEqual(meta["kind"], "backend")
                self.assertEqual(meta["schemaVersion"], 1)
                self.assertNotIn("artifact", meta)
                self.assertEqual(meta["capabilities"], self.EXPECT_CAPABILITIES)
                primary = self.CN_PRIMARY if region == "cn" else self.INTL_PRIMARY
                mirror = self.INTL_PRIMARY if region == "cn" else None
                for concrete in (cpu, gpu):
                    self.assertEqual(concrete["kind"], "backend")
                    self.assertEqual(concrete["alias"], "unlimited-svg")
                    self.assertTrue(concrete["artifact"].startswith(primary))
                    if mirror:
                        self.assertEqual(
                            concrete["mirrors"],
                            [mirror + concrete["artifact"].split(":")[-1]],
                        )
                    else:
                        self.assertNotIn("mirrors", concrete)
                    self.assertTrue(concrete["mutable"])
                    self.assertEqual(concrete["os"], "linux")
                    self.assertEqual(concrete["arch"], "amd64")
                    self.assertRegex(concrete["version"], r"^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z][a-z0-9.-]*)?$")
                self.assertEqual(cpu["id"], "unlimited-svg-cpu")
                self.assertEqual(gpu["id"], "unlimited-svg-cuda12")

    def test_generator_rejects_non_release_image_tag(self):
        module = load_module("backends_generate", "backends/generate.py")
        with self.assertRaises(SystemExit):
            module.validate_image("ghcr.io/shijianjs/localai-unlimited-svg:cpu")
        with self.assertRaises(SystemExit):
            module.validate_image("oci://ghcr.io/shijianjs/localai-unlimited-svg:latest-cpu")

    def test_generator_custom_images(self):
        module = load_module("backends_generate_custom", "backends/generate.py")
        cpu = "ghcr.io/example/usvg:latest-cpu"
        gpu = "ghcr.io/example/usvg:latest-gpu-nvidia-cuda-12"
        gallery = module.gallery_entries(cpu, gpu)
        self.assertEqual(gallery[1]["uri"], f"oci://{cpu}")
        self.assertEqual(gallery[2]["uri"], f"oci://{gpu}")
        self.assertNotIn("mirrors", gallery[1])

    def test_generator_mirrors(self):
        module = load_module("backends_generate_mirrors", "backends/generate.py")
        cpu = "ghcr.nju.edu.cn/example/usvg:latest-cpu"
        gpu = "ghcr.nju.edu.cn/example/usvg:latest-gpu-nvidia-cuda-12"
        gallery = module.gallery_entries(cpu, gpu, ["ghcr.io/example/usvg:latest-cpu"])
        self.assertEqual(gallery[1]["mirrors"], ["oci://ghcr.io/example/usvg:latest-cpu"])
        self.assertNotIn("mirrors", gallery[2])
        library = module.library_entries(cpu, gpu, None, ["ghcr.io/example/usvg:latest-gpu-nvidia-cuda-12"])
        self.assertEqual(library[2]["mirrors"], ["oci://ghcr.io/example/usvg:latest-gpu-nvidia-cuda-12"])

    def test_default_tags_avoid_amd_substring(self):
        module = load_module("backends_generate_tags", "backends/generate.py")
        for region in ("cn", "intl"):
            cpu, gpu, _, _ = module.default_images(region)
            for image in (cpu, gpu):
                self.assertNotIn("amd", image, "IsBackendCompatible treats 'amd' as ROCm-only")


class ApplySourcesTests(unittest.TestCase):
    def test_source_payloads(self):
        module = load_module("apply_sources", "scripts/apply_sources.py")
        model = module.source_payload("model", "gallery", "http://127.0.0.1:8000/")
        self.assertEqual(model["kind"], "model")
        self.assertEqual(model["id"], "unlimited-svg-models")
        self.assertEqual(model["format"], "gallery")
        self.assertEqual(
            model["url"], "http://127.0.0.1:8000/models/dist/cn/gallery.yaml"
        )
        intl = module.source_payload("model", "gallery", "http://127.0.0.1:8000/", "intl")
        self.assertEqual(intl["url"], "http://127.0.0.1:8000/models/dist/intl/gallery.yaml")
        backend = module.source_payload("backend", "library", "http://127.0.0.1:8000")
        self.assertEqual(backend["id"], "unlimited-svg-backends-library")
        self.assertEqual(backend["url"], "http://127.0.0.1:8000/backends/dist/cn/library.yaml")

    def test_default_base_uses_proxy(self):
        module = load_module("apply_sources_proxy", "scripts/apply_sources.py")
        self.assertTrue(module.DEFAULT_BASE.startswith("https://gh-proxy.com/"))
        self.assertIn("raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main", module.DEFAULT_BASE)
        self.assertEqual(module.REGION_BASES["intl"], module.UPSTREAM_BASE)

    def test_detect_format(self):
        module = load_module("apply_sources_detect", "scripts/apply_sources.py")
        self.assertEqual(module.detect_format({}, "auto"), "gallery")
        self.assertEqual(module.detect_format({"official-models": {"enabled": True}}, "auto"), "library")
        self.assertEqual(module.detect_format({}, "gallery"), "gallery")
        self.assertEqual(module.detect_format({}, "library"), "library")


if __name__ == "__main__":
    unittest.main()
