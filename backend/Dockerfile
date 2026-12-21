# Build a LocalAI llama-cpp gRPC backend with Unlimited-SVG support.
# This is a trial build: CPU only, linux/amd64, no official CI matrix.
#
# Usage (from repo root):
#   docker build -f backend/Dockerfile \
#     --build-arg LOCALAI_REF=master \
#     -t localai-unlimited-svg:cpu .
#
# The resulting image is a backend image: it must be registered in a backend
# gallery with `uri: oci://<image>` and a `backend:` override on the model.

FROM ubuntu:24.04 AS builder

ARG DEBIAN_FRONTEND=noninteractive
ARG LOCALAI_REF=master
ARG GH_PROXY=https://gh-proxy.com/

RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake git ca-certificates curl patch pkg-config \
      protobuf-compiler libprotobuf-dev libgrpc++-dev libgrpc-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /work

# Fetch LocalAI source (shallow) - we only need backend/cpp/llama-cpp/.
RUN git clone --depth 1 --branch "${LOCALAI_REF}" \
      https://github.com/mudler/LocalAI.git localai

COPY backend/patches/ /patches/
COPY backend/build-grpc-server.sh /build.sh

# build-grpc-server.sh expects repo root as parent of backend/; restructure.
RUN mkdir -p /work/repo/backend && \
    mv /build.sh /work/repo/backend/ && \
    cp -r /patches /work/repo/backend/ && \
    LOCALAI_SRC=/work/localai bash /work/repo/backend/build-grpc-server.sh

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
      libprotobuf32 libgrpc++1 libgrpc10 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /work/repo/backend/dist/grpc-server /grpc-server
ENTRYPOINT ["/grpc-server"]
