# Build a LocalAI llama-cpp gRPC backend with Unlimited-SVG support.
# This is a trial build: CPU only, linux/amd64, no official CI matrix.
#
# Usage (from repo root):
#   docker build -f backend/Dockerfile \
#     --build-context localai=/path/to/LocalAI \
#     -t localai-unlimited-svg:cpu .
#
# The resulting image is a backend image: it must be registered in a backend
# gallery with `uri: oci://<image>` and a `backend:` override on the model.
# The localai build context supplies only backend/cpp/llama-cpp from a LocalAI
# source tree (the patch pin used here is LocalAI master, not v5.2.0).

FROM ubuntu:24.04 AS builder

ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake git ca-certificates curl patch pkg-config \
      protobuf-compiler protobuf-compiler-grpc libprotobuf-dev libgrpc++-dev libgrpc-dev libjpeg-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /work

# We only need LocalAI's llama-cpp backend recipe (Makefile + prepare.sh + its
# 69 patches); the llama.cpp source itself is downloaded as the pinned commit
# archive, since git fetch from GitHub is unreliable from mainland China.
COPY --from=localai backend/cpp/llama-cpp /work/localai/backend/cpp/llama-cpp
# grpc-server's CMakeLists locates backend.proto six parents above tools/grpc-server.
COPY --from=localai backend/backend.proto /work/localai/backend/backend.proto

COPY backend/patches/ /patches/
COPY backend/cache/ /work/repo/backend/cache/
COPY backend/build-grpc-server.sh /build.sh

# build-grpc-server.sh expects repo root as parent of backend/; restructure.
RUN mkdir -p /work/repo/backend && \
    mv /build.sh /work/repo/backend/build-grpc-server.sh && \
    cp -r /patches /work/repo/backend/ && \
    LOCALAI_SRC=/work/localai bash /work/repo/backend/build-grpc-server.sh

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
      libprotobuf32t64 libgrpc++1.51t64 libgrpc29t64 libjpeg-turbo8 \
      libcares2 libre2-10 libabsl20220623t64 libgomp1 libssl3t64 \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# The build installs a wrapper (grpc-server) plus the real ELF (grpc-server.bin)
# and the llama.cpp shared libraries into backend/dist/. Copy the whole tree:
# copying only the wrapper would leave a broken backend image.
COPY --from=builder /work/repo/backend/dist/ /opt/unlimited-svg/
ENV LD_LIBRARY_PATH=/opt/unlimited-svg

# LocalAI backend images expect /grpc-server as the entrypoint. Forward to the
# wrapper so it can still resolve its sibling binaries via dirname "$0".
RUN printf '#!/bin/sh\nexec /opt/unlimited-svg/grpc-server "$@"\n' > /grpc-server \
    && chmod +x /grpc-server
ENTRYPOINT ["/grpc-server"]
