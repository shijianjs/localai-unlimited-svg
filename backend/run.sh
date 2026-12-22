#!/bin/sh
# LocalAI gRPC backend entry point.
#
# The OCI backend installer extracts the image root filesystem into
# /backends/<name>/ and executes /backends/<name>/run.sh --addr <addr>.
# Therefore this script, the patched llama.cpp gRPC binary and every shared
# library it needs live flat at the image root (next to this file).
# Keep the binary's libraries next to it instead of polluting the host process
# LD_LIBRARY_PATH.
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
LD_LIBRARY_PATH="$DIR${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
  exec "$DIR/grpc-server.bin" "$@"
