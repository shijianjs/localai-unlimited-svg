#!/usr/bin/env python3
"""Register this project's model/backend indexes with a running LocalAI.

Unlike localai-cn-sources, this project only adds two supplemental sources;
it never disables the shipped official ones.

Usage:
    python scripts/apply_sources.py                       # cn edition (gh-proxy URLs, works in China)
    python scripts/apply_sources.py --region intl         # global edition (raw GitHub, HF / ghcr.io)
    python scripts/apply_sources.py --format library      # register library-format indexes
    python scripts/apply_sources.py --base-url http://127.0.0.1:8000
    python scripts/apply_sources.py --no-backends         # model source only (EXTERNAL_GRPC_BACKENDS mode)
    python scripts/apply_sources.py --dry-run

LocalAI captures the model/backend gallery list at startup, so restart it
after applying. Add-on/plugin catalogs refresh live, but this project does
not register either of those here.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any

UA = "localai-unlimited-svg/0.1"
UPSTREAM_BASE = "https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main"
# raw.githubusercontent.com is unreliable from mainland China; route the cn
# edition's YAML source through gh-proxy. Override with --base-url if needed.
DEFAULT_BASE = "https://gh-proxy.com/" + UPSTREAM_BASE

REGION_BASES = {
    "cn": DEFAULT_BASE,
    "intl": UPSTREAM_BASE,
}

# (id, name, relative path template with {region})
SOURCES = {
    "model": {
        "gallery": ("unlimited-svg-models", "Unlimited-SVG models", "models/dist/{region}/gallery.yaml"),
        "library": ("unlimited-svg-models-library", "Unlimited-SVG model library", "models/dist/{region}/library.yaml"),
    },
    "backend": {
        "gallery": ("unlimited-svg-backends", "Unlimited-SVG backends", "backends/dist/{region}/gallery.yaml"),
        "library": ("unlimited-svg-backends-library", "Unlimited-SVG backend library", "backends/dist/{region}/library.yaml"),
    },
}

# Sources whose enabled state tells us which index format this LocalAI build reads.
FORMAT_HINTS = (
    "official-models",
    "official-backends",
    "localai-cn-models-library",
    "localai-cn-backends-library",
    "unlimited-svg-models-library",
    "unlimited-svg-backends-library",
)


class APIError(RuntimeError):
    def __init__(self, status: int, message: str):
        super().__init__(f"HTTP {status}: {message}")
        self.status = status
        self.message = message


class Client:
    def __init__(self, base_url: str, api_key: str = "", timeout: float = 120.0):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout

    def call(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        data = None
        headers = {"Accept": "application/json", "User-Agent": UA}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(
            self.base_url + path, data=data, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read()
                payload = json.loads(raw.decode("utf-8")) if raw else None
                return resp.status, payload
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            message = raw.decode("utf-8", errors="replace")
            try:
                parsed = json.loads(message)
                if isinstance(parsed, dict):
                    err = parsed.get("error")
                    if isinstance(err, dict) and err.get("message"):
                        message = str(err["message"])
                    elif parsed.get("message"):
                        message = str(parsed["message"])
            except Exception:
                pass
            raise APIError(exc.code, message) from exc
        except urllib.error.URLError as exc:
            raise APIError(0, f"cannot reach {self.base_url}: {exc.reason}") from exc


def source_url(base_url: str, rel: str) -> str:
    return f"{base_url.rstrip('/')}/{rel}"


def source_payload(kind: str, fmt: str, base_url: str, region: str = "cn") -> dict[str, Any]:
    sid, name, rel = SOURCES[kind][fmt]
    return {
        "kind": kind,
        "id": sid,
        "name": name,
        "url": source_url(base_url, rel.format(region=region)),
        "format": fmt,
    }


def detect_format(existing: dict[str, Any], requested: str) -> str:
    if requested in ("gallery", "library"):
        return requested
    if any((existing.get(sid) or {}).get("enabled") for sid in FORMAT_HINTS):
        return "library"
    return "gallery"


def desired_sources(fmt: str, base_url: str, with_backends: bool,
                    region: str = "cn") -> list[dict[str, Any]]:
    kinds = ["model", "backend"] if with_backends else ["model"]
    return [source_payload(kind, fmt, base_url, region) for kind in kinds]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--url",
        default=os.environ.get("LOCALAI_URL", "http://localhost:6547"),
        help="LocalAI base URL (default: %(default)s)",
    )
    parser.add_argument(
        "--api-key",
        default=os.environ.get("LOCALAI_API_KEY", ""),
        help="LocalAI API key, if authentication is enabled",
    )
    parser.add_argument(
        "--region",
        choices=["cn", "intl"],
        default=os.environ.get("UNLIMITED_SVG_REGION", "cn"),
        help="registry edition: cn (ModelScope/NJU ghcr via gh-proxy) or intl (HF/ghcr.io direct; default: cn)",
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("UNLIMITED_SVG_SOURCE_BASE", ""),
        help="base URL for the generated YAML files (default: region's base)",
    )
    parser.add_argument(
        "--format",
        choices=["auto", "gallery", "library"],
        default="auto",
        help="index format: auto detects from existing sources (default: auto)",
    )
    parser.add_argument(
        "--no-backends",
        action="store_true",
        help="skip the backend source (use when the gRPC server is mounted with EXTERNAL_GRPC_BACKENDS)",
    )
    parser.add_argument("--dry-run", action="store_true", help="print the planned changes only")
    parser.add_argument("--timeout", type=float, default=120.0, help="HTTP timeout in seconds")
    args = parser.parse_args(argv)

    client = Client(args.url, args.api_key, timeout=args.timeout)
    try:
        _, listing = client.call("GET", "/api/library/sources")
    except APIError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    base_url = args.base_url or REGION_BASES[args.region]
    existing = {s["id"]: s for s in (listing or {}).get("sources", []) if isinstance(s, dict)}
    fmt = detect_format(existing, args.format)
    wanted = desired_sources(fmt, base_url, not args.no_backends, args.region)
    other = "library" if fmt == "gallery" else "gallery"
    stale = [source_payload(kind, other, base_url, args.region) for kind in ("model", "backend")]

    print(f"region: {args.region} · format: {fmt}" + (" (auto-detected)" if args.format == "auto" else ""))
    if args.dry_run:
        for src in stale:
            cur = existing.get(src["id"])
            if cur:
                print(f"[dry-run] disable stale source: {src['id']} ({cur.get('kind')})")
        for src in wanted:
            cur = existing.get(src["id"])
            state = "add" if cur is None else ("replace" if cur.get("url") != src["url"] else "update/enable")
            print(f"[dry-run] {state}: {src['id']} ({src['kind']}) -> {src['url']}")
        return 0

    # A previous run may have added the other format's source; disable it so
    # the gallery does not list these three models twice.
    for src in stale:
        cur = existing.get(src["id"])
        if cur and cur.get("enabled"):
            try:
                client.call("POST", f"/api/library/sources/{src['id']}/disable")
                print(f"disabled stale source: {src['id']}")
            except APIError as exc:
                print(f"warn: could not disable {src['id']}: {exc}", file=sys.stderr)

    for src in wanted:
        sid = src["id"]
        cur = existing.get(sid)
        try:
            if cur and cur.get("url") != src["url"]:
                client.call("DELETE", f"/api/library/sources/{sid}")
                cur = None
            if cur is None:
                client.call("POST", "/api/library/sources", src)
                print(f"added source: {sid} ({src['kind']})")
            else:
                if not cur.get("enabled"):
                    client.call("POST", f"/api/library/sources/{sid}/enable")
                print(f"enabled source: {sid} ({src['kind']})")
        except APIError as exc:
            if exc.status == 409 and cur is None:
                try:
                    client.call("POST", f"/api/library/sources/{sid}/enable")
                    print(f"source already exists, enabled: {sid}")
                except APIError as exc2:
                    print(f"ERROR adding {sid}: {exc2}", file=sys.stderr)
                    return 1
            else:
                print(f"ERROR adding {sid}: {exc}", file=sys.stderr)
                return 1

    try:
        _, listing = client.call("GET", "/api/library/sources")
        print("\nLibrary sources now:")
        for s in (listing or {}).get("sources", []):
            if not str(s.get("id", "")).startswith(("unlimited-svg", "official", "localai")):
                continue
            state = "on" if s.get("enabled") and not s.get("suspended") else "off"
            print(f"  [{state:3}] {s.get('kind'):7} {s.get('id'):30} {s.get('url')}")
    except APIError as exc:
        print(f"warn: could not list sources afterwards: {exc}", file=sys.stderr)

    print(
        "\nDone. Restart LocalAI so the model/backend gallery list picks up the new sources.\n"
        "  gallery mode: GET /models/galleries, /models/available, /backends/available\n"
        "  library mode: GET /api/library/sources and the add-on catalog\n"
        "If the patched grpc-server is mounted with EXTERNAL_GRPC_BACKENDS instead of the OCI image,\n"
        "use --no-backends so the placeholder backend gallery is not registered."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
