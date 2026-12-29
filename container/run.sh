#!/usr/bin/env bash
# Run MiniCPM-o-Demo in a Podman/Docker container with the local GGUF model mounted.
#
# Usage:
#   ./container/run.sh                  # local only: http://localhost:9529 (HTTP)
#   ./container/run.sh --lan            # LAN: https://<host-ip>:9529 (self-signed HTTPS)
#   ./container/run.sh --build          # rebuild the image first
#   ./container/run.sh --detach         # run in background (podman/docker logs -f minicpm-o-demo)
#
# Environment overrides:
#   MODELS_DIR    host model directory (default: ~/models)
#   IMAGE         image name (default: localhost/minicpm-o-demo:latest)
#   PORT          host page port (default: 9529)
#   NAME          container name (default: minicpm-o-demo)
#   CONTAINER_ENGINE  podman or docker (default: auto-detect)
#   NGL, THREADS, CTX_SIZE, BATCH, UBATCH, ENABLE_FC, ENGINE_EXTRA_ARGS
#   MEMORY        container memory limit (default: 25g, no swap)
#   MODEL_GGUF    explicit LLM gguf path relative to MODELS_DIR (optional)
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
MODELS_DIR=${MODELS_DIR:-$HOME/models}
PORT=${PORT:-9529}
NAME=${NAME:-minicpm-o-demo}
MODE=${MODE:-local}
MEMORY=${MEMORY:-25g}
NGL=${NGL:-0}
THREADS=${THREADS:-8}
DETACH=0
DO_BUILD=0
for arg in "$@"; do
    case "$arg" in
        --lan) MODE=lan ;;
        --local) MODE=local ;;
        --build) DO_BUILD=1 ;;
        --detach|-d) DETACH=1 ;;
        -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
        *) echo "Unknown argument: $arg (try --help)" >&2; exit 1 ;;
    esac
done

if [ ! -d "$MODELS_DIR" ]; then
    echo "Model directory not found: $MODELS_DIR" >&2
    echo "Set MODELS_DIR to the directory containing MiniCPM-o-5_5-Q4_K_M.gguf and its submodels." >&2
    exit 1
fi
if [ "$DO_BUILD" = 1 ] || ! "$ENGINE" image inspect "$IMAGE" >/dev/null 2>&1; then
    CONTAINER_ENGINE="$ENGINE" ./container/build.sh
fi

# Replace an existing container with the same name.
if "$ENGINE" container inspect "$NAME" >/dev/null 2>&1; then
    echo "Removing existing container '$NAME'..."
    "$ENGINE" rm -f "$NAME" >/dev/null
fi

RUN_ARGS=(
    --rm
    --name "$NAME"
    --hostname minicpm-o-demo
    --shm-size=1g
    --memory="$MEMORY"
    --memory-swap="$MEMORY"
    -v "$MODELS_DIR:/models:ro"
    -e "MODELS_DIR=/models"
    -e "PAGE_PORT=9529"
    -e "FRONTEND_MODE=$MODE"
    -e "NGL=$NGL"
    -e "THREADS=$THREADS"
    -e "CTX_SIZE=${CTX_SIZE:-16384}"
    -e "BATCH=${BATCH:-2048}"
    -e "UBATCH=${UBATCH:-512}"
    -e "ENABLE_FC=${ENABLE_FC:-0}"
)

# Extra container environment variables (pass through when set)
for var in MODEL_GGUF SEED PRELOAD_TIMEOUT MOE_SLOT_BANK MOE_DECODE_WINDOW ENGINE_EXTRA_ARGS \
           OMNI_TTS_RETRY_FIRST OMNI_O5_WINDOW_MODE OMNI_O5_EAGER_PCM \
           OMNI_O5_AUDIO_GRACE_MS OMNI_O5_REQUIRE_PROMPT_CACHE; do
    if [ -n "${!var:-}" ]; then
        RUN_ARGS+=(-e "$var=${!var}")
    fi
done

if [ "$MODE" = "lan" ]; then
    HOST_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
    if [ -z "$HOST_IP" ]; then
        HOST_IP=127.0.0.1
    fi
    RUN_ARGS+=(-p "${PORT}:9529")
    RUN_ARGS+=(-e "PUBLIC_SAN=IP:${HOST_IP}")
    DISPLAY_URL="https://${HOST_IP}:${PORT}/"
    cat <<EOF
LAN mode: ${DISPLAY_URL} (self-signed certificate; accept the warning)
Note: browsers still require a trusted/secure origin for microphone and camera.
      If camera/mic are blocked, open ${DISPLAY_URL} and accept the certificate.
EOF
else
    RUN_ARGS+=(-p "127.0.0.1:${PORT}:9529")
    DISPLAY_URL="http://localhost:${PORT}/"
fi

# Pass through the Intel/AMD render device for Vulkan acceleration.
if [ -d /dev/dri ]; then
    RUN_ARGS+=(--device /dev/dri:/dev/dri)
    if [ "$ENGINE" = "podman" ] && [ "$(id -u)" -ne 0 ]; then
        RUN_ARGS+=(--group-add keep-groups)
    fi
else
    echo "Warning: /dev/dri not found; the engine will run on CPU (very slow)." >&2
fi

echo "Starting container '$NAME' ($IMAGE) with $ENGINE"
echo "Model directory: $MODELS_DIR -> /models (read-only)"
echo "Memory limit: $MEMORY (no swap); NGL=$NGL, THREADS=$THREADS"
echo "Web UI: $DISPLAY_URL"
echo "Logs:   $ENGINE logs -f $NAME"
if [ "$DETACH" = 1 ]; then
    "$ENGINE" run -d "${RUN_ARGS[@]}" "$IMAGE"
    echo "Started in background. Follow logs with: $ENGINE logs -f $NAME"
else
    echo "Press Ctrl-C to stop."
    exec "$ENGINE" run -it "${RUN_ARGS[@]}" "$IMAGE"
fi
