#!/usr/bin/env bash
# Build the SVG Workbench add-on: UI bundle, Linux/amd64 executable, zip.
#
# Usage (from this repository root):
#   bash scripts/build_addon.sh
#   LOCALAI_SRC=/path/to/LocalAI bash scripts/build_addon.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADDON="$ROOT/addons/svg-workbench"
LOCALAI_SRC="${LOCALAI_SRC:-S:/workspace/github/mudler/LocalAI}"
PYTHON="${PYTHON:-python}"

if [ ! -d "$ADDON/ui/node_modules" ]; then
  echo "==> install UI dependencies"
  (cd "$ADDON/ui" && npm install --no-audit --no-fund)
fi

echo "==> build UI bundle"
node "$ADDON/ui/build.mjs"

echo "==> build Go executable (Linux/amd64)"
MSYS_NO_PATHCONV=1 docker build \
  --build-context "localai=$LOCALAI_SRC" \
  -f "$ADDON/Dockerfile" \
  --output "type=local,dest=$ADDON/dist" \
  "$ADDON"

echo "==> package zip"
"$PYTHON" "$ROOT/scripts/package_addon.py"
