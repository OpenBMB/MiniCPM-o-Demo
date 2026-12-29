# syntax=docker/dockerfile:1
# MiniCPM-o 5.5 local stack in one container:
#   llama-omni-server -> gateway -> worker -> web app (Vite preview + gallery)
#
# Build:  ./container/build.sh
# Run:    MODELS_DIR=/path/to/models ./container/run.sh --detach
# The model directory is mounted read-only at /models, never copied into the image.

# ----------------------------------------------------------------------------
# Stage 1: build the llama.cpp-omni inference engine (Vulkan backend)
# ----------------------------------------------------------------------------
FROM debian:trixie-slim AS engine-build

ARG LLAMA_OMNI_REPO=https://github.com/tc-mb/llama.cpp-omni.git
# Pinned to the commit this container configuration was tested against.
# Override with --build-arg LLAMA_OMNI_REF=<commit-or-branch>.
ARG LLAMA_OMNI_REF=7a44ba2c5b35c1799610e817f6de34a8f84a8f40

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake ninja-build pkg-config ca-certificates git \
        python3 libvulkan-dev glslc spirv-headers libssl-dev \
    && rm -rf /var/lib/apt/lists/*

RUN git init /src \
    && git -C /src remote add origin "$LLAMA_OMNI_REPO" \
    && git -C /src fetch --depth 1 origin "$LLAMA_OMNI_REF" \
    && git -C /src checkout --detach FETCH_HEAD

WORKDIR /src
COPY container/patch_engine.py /tmp/patch_engine.py
RUN python3 /tmp/patch_engine.py /src && rm -f /tmp/patch_engine.py

RUN cmake -S . -B build -G Ninja \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_CXX_FLAGS=-fpermissive \
        -DGGML_VULKAN=ON \
        -DGGML_NATIVE=ON \
        -DLLAMA_BUILD_TESTS=OFF \
        -DLLAMA_BUILD_EXAMPLES=OFF \
        -DLLAMA_BUILD_SERVER=ON \
        -DLLAMA_BUILD_TOOLS=ON \
        -DLLAMA_BUILD_UI=OFF \
        -DLLAMA_USE_PREBUILT_UI=OFF \
        -DLLAMA_OPENSSL=OFF \
        -DLLAMA_BUILD_APP=OFF \
    && cmake --build build --target llama-omni-server llama-omni-cli --parallel 8

# ----------------------------------------------------------------------------
# Stage 2: runtime image with engine + bridge + web app
# ----------------------------------------------------------------------------
# Runtime uses Debian sid: Mesa 26.x there supports newer Vulkan devices such as
# Intel Arc B390 (Panther Lake); trixie's Mesa 25.0 only exposes llvmpipe.
FROM debian:sid-slim AS runtime

ARG NODE_VERSION=24.24.0
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl xz-utils \
        python3 python3-venv python3-pip \
        libvulkan1 mesa-vulkan-drivers libgomp1 libatomic1 \
        openssl procps less util-linux tini \
    && rm -rf /var/lib/apt/lists/*

# Node.js 24 by tarball (the demo requires >= 22.12; sid only ships Node 26)
RUN set -euo pipefail; \
    case "$(uname -m)" in \
        x86_64) node_arch=x64 ;; \
        aarch64|arm64) node_arch=arm64 ;; \
        *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;; \
    esac; \
    base="https://nodejs.org/dist/v${NODE_VERSION}"; \
    tarball="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"; \
    curl -fsSL "$base/SHASUMS256.txt" -o /tmp/SHASUMS256.txt; \
    curl -fsSL "$base/$tarball" -o "/tmp/$tarball"; \
    (cd /tmp && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -); \
    tar -xJf "/tmp/$tarball" -C /usr/local --strip-components=1; \
    rm -f "/tmp/$tarball" /tmp/SHASUMS256.txt; \
    node -v && npm -v

# Engine binaries + shared libraries
COPY --from=engine-build /src/build/bin/ /opt/llama-omni/bin/
COPY --from=engine-build /src/tools/omni/assets/ /opt/llama-omni/tools/omni/assets/
ENV LD_LIBRARY_PATH=/opt/llama-omni/bin

# Web app + local C++ bridge
WORKDIR /app
COPY app/ /app/app/
COPY cpp/ /app/cpp/

# Container-friendly launcher tweaks:
#  - listen on 0.0.0.0 when SERVE_HOST is set (needed for published container ports)
#  - allow extra TLS SAN entries via PUBLIC_SAN (LAN / HTTPS mode)
COPY container/patch_serve.py /tmp/patch_serve.py
RUN python3 /tmp/patch_serve.py && rm -f /tmp/patch_serve.py

# Python envs: gallery scene service (app/.venv) and gateway/worker bridge
RUN python3 -m venv /app/app/.venv \
    && /app/app/.venv/bin/pip install --no-cache-dir -q -r /app/app/gallery/requirements.txt \
    && python3 -m venv /opt/bridge-venv \
    && /opt/bridge-venv/bin/pip install --no-cache-dir -q -r /app/cpp/requirements.txt

# Frontend dependencies (built at container start so VITE_* flags apply)
RUN cd /app/app/playground && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund

RUN mkdir -p /var/log/minicpm /var/lib/minicpm/output /var/lib/minicpm/tmp
COPY container/entrypoint.sh /usr/local/bin/minicpm-entrypoint
RUN chmod +x /usr/local/bin/minicpm-entrypoint

ENV MODELS_DIR=/models \
    PAGE_PORT=9529 \
    FRONTEND_MODE=local \
    TMPDIR=/var/lib/minicpm/tmp

WORKDIR /opt/llama-omni

EXPOSE 9529

ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/usr/local/bin/minicpm-entrypoint"]
