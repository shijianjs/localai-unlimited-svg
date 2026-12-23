#!/usr/bin/env python3
"""Structural tests for the generated LocalAI registry files."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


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


class ModelRegistryTests(unittest.TestCase):
    def test_gallery_entries_use_inline_config_maps(self):
        entries = load_yaml("models/dist/gallery.yaml")
        self.assertEqual(len(entries), 6)
        self.assertEqual(
            [e["name"] for e in entries],
            [
                "unlimited-svg-iq4_xs",
                "unlimited-svg-q4_k_m",
                "unlimited-svg-q5_k_m",
                "unlimited-svg-q6_k",
                "unlimited-svg-q8_0",
                "unlimited-svg-q8_0-bf16proj",
            ],
        )
        for entry in entries:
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
                self.assertTrue(f["uri"].startswith("https://www.modelscope.cn/models/"))
                self.assertRegex(f["sha256"], r"^[0-9a-f]{64}$")
        # The BF16 variant is the only entry using the BF16 projector.
        bf16 = entries[-1]
        self.assertEqual(bf16["config_file"]["mmproj"], "mmproj-Unlimited-SVG-BF16.gguf")
        self.assertEqual(
            bf16["files"][1]["sha256"],
            "b2dbddb377e0da59512e471fa47851b0da8a4e684be088a2079146b2527831d8",
        )

    def test_library_entries_use_inline_config_maps(self):
        entries = load_yaml("models/dist/library.yaml")
        self.assertEqual(len(entries), 6)
        for entry in entries:
            cfg = entry["model"]["configFile"]
            self.assertIsInstance(cfg, dict)
            self.assertEqual(cfg["backend"], "unlimited-svg")
            self.assertEqual(cfg["template"], {"use_tokenizer_template": True})
            self.assertEqual(entry["model"]["overrides"]["backend"], "unlimited-svg")


class BackendRegistryTests(unittest.TestCase):
    EXPECT_CAPABILITIES = {
        "default": "unlimited-svg-cpu",
        "nvidia": "unlimited-svg-cuda12",
        "nvidia-cuda-12": "unlimited-svg-cuda12",
    }

    def test_gallery_has_meta_cpu_and_gpu_backends(self):
        entries = load_yaml("backends/dist/gallery.yaml")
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
        for concrete in (cpu, gpu):
            self.assertTrue(
                concrete["uri"].startswith("oci://ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:"),
                "primary URI must be the China-reachable NJU mirror",
            )
            self.assertRegex(concrete["uri"], r":latest-[a-z0-9._-]+$")
            self.assertEqual(len(concrete["mirrors"]), 1)
            self.assertTrue(
                concrete["mirrors"][0].startswith("oci://ghcr.io/shijianjs/localai-unlimited-svg:")
            )
        self.assertNotEqual(cpu["uri"], gpu["uri"])

    def test_library_entries_are_valid_catalog_releases(self):
        entries = load_yaml("backends/dist/library.yaml")
        self.assertEqual(len(entries), 3)
        meta, cpu, gpu = entries
        self.assertEqual(meta["kind"], "backend")
        self.assertEqual(meta["schemaVersion"], 1)
        self.assertNotIn("artifact", meta)
        self.assertEqual(meta["capabilities"], self.EXPECT_CAPABILITIES)
        for concrete in (cpu, gpu):
            self.assertEqual(concrete["kind"], "backend")
            self.assertEqual(concrete["alias"], "unlimited-svg")
            self.assertTrue(concrete["artifact"].startswith("oci://ghcr.nju.edu.cn/"))
            self.assertEqual(
                concrete["mirrors"],
                [concrete["artifact"].replace("oci://ghcr.nju.edu.cn/", "oci://ghcr.io/")],
            )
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
        gallery = module.gallery_entries(cpu, gpu, ["ghcr.io/example/usvg:latest-cpu"], None)
        self.assertEqual(gallery[1]["mirrors"], ["oci://ghcr.io/example/usvg:latest-cpu"])
        self.assertNotIn("mirrors", gallery[2])
        library = module.library_entries(cpu, gpu, None, ["ghcr.io/example/usvg:latest-gpu-nvidia-cuda-12"])
        self.assertEqual(library[2]["mirrors"], ["oci://ghcr.io/example/usvg:latest-gpu-nvidia-cuda-12"])

    def test_default_tags_avoid_amd_substring(self):
        module = load_module("backends_generate_tags", "backends/generate.py")
        for image in (module.DEFAULT_CPU_IMAGE, module.DEFAULT_GPU_IMAGE):
            self.assertNotIn("amd", image, "IsBackendCompatible treats 'amd' as ROCm-only")


class ApplySourcesTests(unittest.TestCase):
    def test_source_payloads(self):
        module = load_module("apply_sources", "scripts/apply_sources.py")
        model = module.source_payload("model", "gallery", "http://127.0.0.1:8000/")
        self.assertEqual(model["kind"], "model")
        self.assertEqual(model["id"], "unlimited-svg-models")
        self.assertEqual(model["format"], "gallery")
        self.assertEqual(
            model["url"], "http://127.0.0.1:8000/models/dist/gallery.yaml"
        )
        backend = module.source_payload("backend", "library", "http://127.0.0.1:8000")
        self.assertEqual(backend["id"], "unlimited-svg-backends-library")
        self.assertEqual(backend["format"], "library")

    def test_default_base_uses_proxy(self):
        module = load_module("apply_sources_proxy", "scripts/apply_sources.py")
        self.assertTrue(module.DEFAULT_BASE.startswith("https://gh-proxy.com/"))
        self.assertIn("raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main", module.DEFAULT_BASE)

    def test_detect_format(self):
        module = load_module("apply_sources_detect", "scripts/apply_sources.py")
        self.assertEqual(module.detect_format({}, "auto"), "gallery")
        self.assertEqual(module.detect_format({"official-models": {"enabled": True}}, "auto"), "library")
        self.assertEqual(module.detect_format({}, "gallery"), "gallery")
        self.assertEqual(module.detect_format({}, "library"), "library")


if __name__ == "__main__":
    unittest.main()
