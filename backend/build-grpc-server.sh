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
# Output: backend/dist/grpc-server (Linux x86_64)
#
# GPU build:
#   GGML_CUDA=ON CUDA_ARCHITECTURES=86 JOBS=4 bash backend/build-grpc-server.sh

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
LLAMA_DIR="$BACKEND_DIR/llama.cpp"
LLAMA_PIN="$(sed -n 's/^LLAMA_VERSION?=//p' "$BACKEND_DIR/Makefile" | tr -d '\r' | head -n 1)"
TARBALL="$BACKEND_DIR/llama.cpp-${LLAMA_PIN}.tar.gz"

# git fetch from GitHub is unreliable from mainland China (TLS resets). The
# pinned source archive is identical for our purposes, and prepare.sh only
# uses `git rev-parse` for a cache-key suffix (it has an `unknown` fallback).
# Prefer a pre-downloaded archive copied into the build context; fall back to
# gh-proxy and direct GitHub. Every candidate is verified with tar -tzf before
# use, because proxy downloads can be silently truncated.
if [ ! -f "$LLAMA_DIR/CMakeLists.txt" ]; then
  rm -rf "$LLAMA_DIR"
  mkdir -p "$LLAMA_DIR"
  CACHE_DIR="${LLAMA_TARBALL_CACHE:-$ROOT/backend/cache}"
  LOCAL_TARBALL="$(find "$CACHE_DIR" -maxdepth 1 -name "llama.cpp-${LLAMA_PIN}.tar.gz" -print -quit 2>/dev/null || true)"
  fetched=0
  if [ -n "$LOCAL_TARBALL" ] && tar -tzf "$LOCAL_TARBALL" >/dev/null 2>&1; then
    echo "using cached source archive: $LOCAL_TARBALL"
    cp "$LOCAL_TARBALL" "$TARBALL"
    fetched=1
  fi
  if [ "$fetched" -ne 1 ]; then
    URLS=(
      "https://gh-proxy.com/https://github.com/ggerganov/llama.cpp/archive/${LLAMA_PIN}.tar.gz"
      "https://github.com/ggerganov/llama.cpp/archive/${LLAMA_PIN}.tar.gz"
    )
    for url in "${URLS[@]}"; do
      echo "trying $url"
      if curl -fL --retry 3 --connect-timeout 20 -o "$TARBALL" "$url" \
         && tar -tzf "$TARBALL" >/dev/null 2>&1; then
        fetched=1
        break
      fi
    done
  fi
  if [ "$fetched" -ne 1 ]; then
    echo "failed to obtain a valid llama.cpp source archive" >&2
    exit 1
  fi
  tar -xzf "$TARBALL" -C "$LLAMA_DIR" --strip-components=1
  rm -f "$TARBALL"
fi

# LocalAI's Makefile creates this directory before running prepare.sh; do the
# same here. prepare.sh applies LocalAI's 69 patches and copies the gRPC
# server sources into llama.cpp/tools/grpc-server.
mkdir -p "$LLAMA_DIR/tools/grpc-server"
(
  cd "$BACKEND_DIR"
  bash prepare.sh
)

echo "==> 2/4 Apply Unlimited-SVG patches on top of LocalAI's tree"
cd "$LLAMA_DIR"
patch -p1 --forward < "$PATCH_DIR/0200-unlimited-svg-upstream-clean.patch"
patch -p1 --forward < "$PATCH_DIR/0201-unlimited-svg-localai-pin.patch"

echo "==> 3/4 Configure and build grpc-server (CPU)"

# Ubuntu 24.04's libprotobuf-dev does not ship the CMake config package that
# LocalAI's grpc-server CMakeLists requires. Use CMake's FindProtobuf module
# instead and expose the target name the rest of the file expects.
GRPC_CMAKE="$LLAMA_DIR/tools/grpc-server/CMakeLists.txt"
GRPC_SERVER_CPP="$LLAMA_DIR/tools/grpc-server/grpc-server.cpp"
sed -i 's/find_package(Protobuf CONFIG REQUIRED)/find_package(Protobuf REQUIRED)/' "$GRPC_CMAKE"
# LocalAI master has a typo: std::optional<std::string> has no .empty().
# The condition means "no explicit grpc servers option was supplied".
sed -i 's/grpc_servers_option\.empty()/!grpc_servers_option.has_value()/' "$GRPC_SERVER_CPP"
sed -i '/find_package(gRPC CONFIG REQUIRED)/a\
if(NOT TARGET protobuf::libprotobuf)\
  add_library(protobuf::libprotobuf UNKNOWN IMPORTED)\
  set_target_properties(protobuf::libprotobuf PROPERTIES\
    IMPORTED_LOCATION "${Protobuf_LIBRARY}"\
    INTERFACE_INCLUDE_DIRECTORIES "${Protobuf_INCLUDE_DIRS}")\
endif()' "$GRPC_CMAKE"

GGML_CUDA="${GGML_CUDA:-OFF}"
CUDA_ARCHITECTURES="${CUDA_ARCHITECTURES:-86}"
JOBS="${JOBS:-$(nproc)}"

CMAKE_EXTRA=()
# ggml defaults GGML_NATIVE=ON (-march=native). On GitHub Actions the CI
# runner's CPU sets the baseline ISA for libggml-cpu.so, which can include
# instructions (e.g. AVX-512/GFNI) the end user's CPU lacks -> SIGILL at
# backend startup before "system info". OFF builds a portable x86-64 baseline
# with runtime CPU-feature dispatch to all optimized kernels.
CMAKE_EXTRA+=("-DGGML_NATIVE=OFF")
if [ "$GGML_CUDA" = "ON" ]; then
  CMAKE_EXTRA+=("-DCMAKE_CUDA_ARCHITECTURES=$CUDA_ARCHITECTURES")
  # The LocalAI image ships only the CUDA runtime (libcudart), no driver stub
  # (libcuda.so). ggml-cuda's VMM path calls cuMemCreate/cuMemMap directly and
  # forces a link against libcuda.so, which is not present at build time.
  # NO_VMM uses ordinary cudaMalloc instead; still full GPU inference.
  CMAKE_EXTRA+=("-DGGML_CUDA_NO_VMM=ON")
  # llama.cpp defaults GGML_CUDA_NCCL=ON. The CI base image
  # (nvidia/cuda:*-devel) ships libnccl-dev, so CMake links libnccl.so.2 into
  # libggml-cuda.so, but our FROM scratch runtime cannot satisfy NCCL's
  # transitive dependencies -> libggml-cuda.so fails to load and the backend
  # dies before "system info". Single-GPU inference never uses NCCL anyway;
  # disabling it matches the known-good local build and drops ~374 MB.
  CMAKE_EXTRA+=("-DGGML_CUDA_NCCL=OFF")
fi

mkdir -p build
cd build
cmake .. \
  -DGGML_CUDA="$GGML_CUDA" \
  "${CMAKE_EXTRA[@]}" \
  -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF \
  -DCMAKE_BUILD_TYPE=Release
cmake --build . --config Release --target grpc-server -j "$JOBS"

echo "==> 4/4 Install binary and shared libraries"
# We are inside llama.cpp/build, so the CMake output directory is ./bin.
cp bin/grpc-server "$OUT_DIR/grpc-server.bin"
cp bin/*.so* "$OUT_DIR/"

# LocalAI's OCI backend installer extracts the image root filesystem into
# /backends/<name>/ and runs /backends/<name>/run.sh --addr <addr>. Nothing
# from the image's /usr/lib is on the library search path after extraction, so
# every transitive shared-library dependency must sit next to the binary.
# Recursively resolve ldd dependencies and copy the non-core ones (glibc and
# libstdc++ come from the LocalAI host container) into OUT_DIR.
CORE_LIB='^(libc\.so|libm\.so|libpthread\.so|libdl\.so|librt\.so|ld-linux|libstdc\+\+\.so|libgcc_s\.so|libresolv\.so|libnsl\.so|linux-vdso)'
# Resolve sibling libraries in OUT_DIR too, so ldd walks their dependencies.
export LD_LIBRARY_PATH="$OUT_DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
if [ "$GGML_CUDA" = "ON" ]; then
  export LD_LIBRARY_PATH="/usr/local/cuda/targets/x86_64-linux/lib:$LD_LIBRARY_PATH"
fi
queue=("$OUT_DIR/grpc-server.bin")
for f in "$OUT_DIR"/*.so*; do
  if [ -f "$f" ]; then queue+=("$f"); fi
done
while [ "${#queue[@]}" -gt 0 ]; do
  next=()
  for f in "${queue[@]}"; do
    for lib in $(ldd "$f" 2>/dev/null | awk '/=> \// {print $3} /^\s*\/.*\(0x/ {print $1}'); do
      if [ ! -f "$lib" ]; then continue; fi
      base="$(basename "$lib")"
      if [[ "$base" =~ $CORE_LIB ]]; then continue; fi
      if [ ! -e "$OUT_DIR/$base" ]; then
        cp -L "$lib" "$OUT_DIR/$base"
        next+=("$OUT_DIR/$base")
      fi
    done
  done
  queue=("${next[@]}")
done

cat > "$OUT_DIR/grpc-server" <<'EOF'
#!/bin/sh
# External-backend entry point: LocalAI executes this path directly. Keep the
# patched llama.cpp shared libraries next to the binary instead of polluting
# the host process LD_LIBRARY_PATH.
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
LD_LIBRARY_PATH="$DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
  exec "$DIR/grpc-server.bin" "$@"
EOF
cp "$OUT_DIR/grpc-server" "$OUT_DIR/run.sh"
chmod +x "$OUT_DIR/grpc-server" "$OUT_DIR/run.sh"
echo "==> Collected $(find "$OUT_DIR" -maxdepth 1 -name '*.so*' | wc -l) shared libraries into $OUT_DIR"
ls -lh "$OUT_DIR/grpc-server" "$OUT_DIR/grpc-server.bin" "$OUT_DIR/run.sh"
echo "Done: $OUT_DIR/grpc-server"
