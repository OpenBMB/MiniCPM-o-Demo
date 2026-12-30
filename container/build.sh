#!/usr/bin/env bash
# Build the MiniCPM-o-Demo container image with Podman or Docker.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

if [ -n "${CONTAINER_ENGINE:-}" ]; then
    ENGINE=$CONTAINER_ENGINE
elif command -v podman >/dev/null 2>&1; then
    ENGINE=podman
elif command -v docker >/dev/null 2>&1; then
    ENGINE=docker
else
    echo "podman or docker is required" >&2
    exit 1
fi

IMAGE=${IMAGE:-localhost/minicpm-o-demo:latest}
EXTRA=()
if [ -n "${LLAMA_OMNI_REPO:-}" ]; then
    EXTRA+=(--build-arg "LLAMA_OMNI_REPO=$LLAMA_OMNI_REPO")
fi
if [ -n "${LLAMA_OMNI_REF:-}" ]; then
    EXTRA+=(--build-arg "LLAMA_OMNI_REF=$LLAMA_OMNI_REF")
fi

"$ENGINE" build -t "$IMAGE" -f "$ROOT/Dockerfile" "${EXTRA[@]}" "$@" "$ROOT"
echo "Built $IMAGE with $ENGINE"
