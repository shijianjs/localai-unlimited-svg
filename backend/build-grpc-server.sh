#!/usr/bin/env bash
# Build a LocalAI llama-cpp gRPC backend with the Unlimited-SVG patches applied.
#
# Strategy: reuse LocalAI's own Makefile, which pins llama.cpp to 467be7e and
# runs prepare.sh (applying its 69 patches + copying grpc-server sources).
# We inject our two patches AFTER prepare.sh, so they apply to the exact tree
# LocalAI builds from - no fork of LocalAI required.
#
# Usage (from this repository root):
#   bash backend/build-grpc-server.sh
# Output: backend/dist/grpc-server (Linux x86_64, CPU)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCALAI_SRC="${LOCALAI_SRC:-S:/workspace/github/mudler/LocalAI}"
BACKEND_DIR="$LOCALAI_SRC/backend/cpp/llama-cpp"
PATCH_DIR="$ROOT/backend/patches"
OUT_DIR="$ROOT/backend/dist"

if [ ! -d "$BACKEND_DIR" ]; then
  echo "LocalAI source not found at $LOCALAI_SRC (set LOCALAI_SRC)" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

echo "==> 1/4 Fetch llama.cpp pin and prepare LocalAI's grpc-server tree"
# `llama.cpp/tools/grpc-server` target runs prepare.sh, which applies LocalAI's
# own patches and copies the gRPC server sources into llama.cpp/tools/grpc-server.
make -C "$BACKEND_DIR" llama.cpp/tools/grpc-server

LLAMA_DIR="$BACKEND_DIR/llama.cpp"

echo "==> 2/4 Apply Unlimited-SVG patches on top of LocalAI's tree"
cd "$LLAMA_DIR"
patch -p1 --forward < "$PATCH_DIR/0200-unlimited-svg-upstream-clean.patch"
patch -p1 --forward < "$PATCH_DIR/0201-unlimited-svg-localai-pin.patch"

echo "==> 3/4 Configure and build grpc-server (CPU)"
mkdir -p build
cd build
cmake .. \
  -DGGML_CUDA=OFF \
  -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF \
  -DCMAKE_BUILD_TYPE=Release
cmake --build . --config Release --target grpc-server -j "$(nproc)"

echo "==> 4/4 Install binary"
cp build/bin/grpc-server "$OUT_DIR/grpc-server"
ls -lh "$OUT_DIR/grpc-server"
echo "Done: $OUT_DIR/grpc-server"
