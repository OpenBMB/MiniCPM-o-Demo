#!/usr/bin/env bash
# Launch the full local MiniCPM-o 5.5 stack inside one container:
#   llama-omni-server (engine) -> gateway -> worker -> web app (vite + gallery)
set -Eeuo pipefail

MODELS_DIR=${MODELS_DIR:-/models}
PAGE_PORT=${PAGE_PORT:-9529}
FRONTEND_MODE=${FRONTEND_MODE:-local}
ENGINE_PORT=19095
GATEWAY_PORT=8066
GATEWAY_INTERNAL_PORT=8067
WORKER_PORT=22465
LOG_DIR=/var/log/minicpm
STATE_DIR=/var/lib/minicpm
ENGINE_BIN=/opt/llama-omni/bin/llama-omni-server
BRIDGE_PY=/opt/bridge-venv/bin/python

mkdir -p "$LOG_DIR" "$STATE_DIR/output" "$STATE_DIR/tmp"

log() { printf '[entrypoint] %s\n' "$*" >&2; }

# ---------------------------------------------------------------------------
# Locate the model
# ---------------------------------------------------------------------------
find_model() {
    if [ -n "${MODEL_GGUF:-}" ]; then
        if [ ! -f "$MODEL_GGUF" ]; then
            log "MODEL_GGUF is set but not found: $MODEL_GGUF"
            exit 1
        fi
        printf '%s\n' "$MODEL_GGUF"
        return
    fi

    local f
    shopt -s nullglob
    for f in \
        "$MODELS_DIR/MiniCPM-o-5_5-Q4_K_M.gguf" \
        "$MODELS_DIR"/*/MiniCPM-o-5_5-Q4_K_M.gguf \
        "$MODELS_DIR/MiniCPM-o-5_5-Q8_0.gguf" \
        "$MODELS_DIR"/*/MiniCPM-o-5_5-Q8_0.gguf; do
        if [ -f "$f" ]; then
            printf '%s\n' "$f"
            return
        fi
    done
    for f in "$MODELS_DIR"/*.gguf "$MODELS_DIR"/*/*.gguf; do
        case "$(basename "$f")" in
            MiniCPM-o-5_5*.gguf)
                case "$(basename "$f")" in
                    *projector*|*audio*|*vision*|*tts*) continue ;;
                esac
                printf '%s\n' "$f"
                return
                ;;
        esac
    done
    return 1
}

MODEL=$(find_model || true)
if [ -z "$MODEL" ]; then
    cat >&2 <<EOF
[entrypoint] ERROR: MiniCPM-o 5.5 GGUF model not found under $MODELS_DIR

Expected layout (mounted read-only):
  $MODELS_DIR/
  ├── MiniCPM-o-5_5-Q4_K_M.gguf          (or Q8_0; ~21 GB)
  ├── audio/MiniCPM-o-5_5-audio-F16.gguf
  ├── vision/MiniCPM-o-5_5-vision-F16.gguf
  ├── tts/MiniCPM-o-5_5-tts-F16.gguf
  ├── tts/MiniCPM-o-5_5-projector-F16.gguf
  └── token2wav-gguf/
      ├── encoder.gguf
      ├── flow_matching.gguf
      ├── flow_extra.gguf
      ├── causal_hift.gguf
      └── prompt_cache.gguf

Mount it with:  MODELS_DIR=/path/to/models ./container/run.sh   (MODELS_DIR defaults to ~/models)
Or set MODEL_GGUF to the full path of the LLM gguf.
EOF
    exit 1
fi
MODEL_DIR=$(dirname "$MODEL")
log "Using model: $MODEL"

# Verify the auxiliary GGUF files the engine resolves relative to the LLM path.
missing=0
check_glob() {
    local desc=$1; shift
    shopt -s nullglob
    local matches=("$@")
    if [ ${#matches[@]} -eq 0 ]; then
        log "missing $desc"
        missing=1
    fi
}
check_glob "vision model ($MODEL_DIR/vision/*.gguf)" "$MODEL_DIR"/vision/*.gguf
check_glob "audio model ($MODEL_DIR/audio/*.gguf)" "$MODEL_DIR"/audio/*.gguf
check_glob "TTS model ($MODEL_DIR/tts/*tts*.gguf)" "$MODEL_DIR"/tts/*tts*.gguf
check_glob "TTS projector ($MODEL_DIR/tts/*projector*.gguf)" "$MODEL_DIR"/tts/*projector*.gguf
for f in encoder.gguf flow_matching.gguf flow_extra.gguf causal_hift.gguf prompt_cache.gguf; do
    if [ ! -f "$MODEL_DIR/token2wav-gguf/$f" ]; then
        log "missing token2wav file: $MODEL_DIR/token2wav-gguf/$f"
        missing=1
    fi
done
if [ "$missing" -ne 0 ]; then
    log "Model directory is incomplete; see the layout above (fetch with: hf download openbmb/MiniCPM-o-5_5-gguf --local-dir $MODEL_DIR)."
    exit 1
fi

# ---------------------------------------------------------------------------
# Engine tuning defaults (from llama.cpp-omni docs/SKILL.md)
# ---------------------------------------------------------------------------
export OMNI_TTS_RETRY_FIRST=${OMNI_TTS_RETRY_FIRST:-1}
export OMNI_O5_WINDOW_MODE=${OMNI_O5_WINDOW_MODE:-capacity}
export OMNI_O5_EAGER_PCM=${OMNI_O5_EAGER_PCM:-1}
export OMNI_O5_AUDIO_GRACE_MS=${OMNI_O5_AUDIO_GRACE_MS:-120}
export OMNI_O5_REQUIRE_PROMPT_CACHE=${OMNI_O5_REQUIRE_PROMPT_CACHE:-1}

if [ -n "${MOE_SLOT_BANK:-}" ]; then
    export LLAMA_MOE_KEEP_DECODE=${LLAMA_MOE_KEEP_DECODE:-1}
    export LLAMA_MOE_LOOKAHEAD_PREFETCH=${LLAMA_MOE_LOOKAHEAD_PREFETCH:-1}
    export LLAMA_MOE_LOOKAHEAD_PREFETCH_DEPTH=${LLAMA_MOE_LOOKAHEAD_PREFETCH_DEPTH:-8}
    export LLAMA_MOE_IO_THREADS=${LLAMA_MOE_IO_THREADS:-8}
    export LLAMA_MOE_F_NOCACHE=${LLAMA_MOE_F_NOCACHE:-0}
fi

ENGINE_ARGS=(
    -m "$MODEL"
    -ngl "${NGL:-0}"
    -c "${CTX_SIZE:-16384}"
    -b "${BATCH:-2048}"
    -ub "${UBATCH:-512}"
    -t "${THREADS:-8}"
    --seed "${SEED:-123}"
    --host 127.0.0.1
    --port "$ENGINE_PORT"
)
if [ -n "${MOE_SLOT_BANK:-}" ]; then
    ENGINE_ARGS+=(--moe-slot-bank "$MOE_SLOT_BANK")
    ENGINE_ARGS+=(--moe-decode-window "${MOE_DECODE_WINDOW:-48}")
fi
if [ -n "${ENGINE_EXTRA_ARGS:-}" ]; then
    # shellcheck disable=SC2206
    ENGINE_ARGS+=(${ENGINE_EXTRA_ARGS})
fi

# ---------------------------------------------------------------------------
# Process helpers
# ---------------------------------------------------------------------------
PIDS=()
NAMES=()
STREAM_PIDS=()

start_service() {
    local name=$1; shift
    local logfile="$LOG_DIR/$name.log"
    : > "$logfile"
    setsid stdbuf -oL -eL "$@" >>"$logfile" 2>&1 &
    local pid=$!
    PIDS+=("$pid")
    NAMES+=("$name")
    ( tail -n +1 -F "$logfile" 2>/dev/null | sed -u "s/^/[$name] /" ) &
    STREAM_PIDS+=("$!")
    printf '%s\n' "$pid" > "$STATE_DIR/$name.pid"
}

wait_http() {
    local url=$1 timeout=${2:-60} name=${3:-$1}
    local i
    for ((i = 0; i < timeout * 4; i++)); do
        if curl -fsS --max-time 2 -o /dev/null "$url" 2>/dev/null; then
            return 0
        fi
        sleep 0.25
    done
    log "Timed out waiting for $name ($url)"
    return 1
}

check_alive() {
    local i
    for i in "${!PIDS[@]}"; do
        if ! kill -0 "${PIDS[$i]}" 2>/dev/null; then
            log "Service '${NAMES[$i]}' exited unexpectedly."
            return 1
        fi
    done
    return 0
}

cleanup() {
    trap - TERM INT EXIT
    log "Stopping services..."
    local i
    for i in "${!PIDS[@]}"; do
        kill -TERM -- "-${PIDS[$i]}" 2>/dev/null || kill -TERM "${PIDS[$i]}" 2>/dev/null || true
    done
    sleep 2
    for i in "${!PIDS[@]}"; do
        kill -KILL -- "-${PIDS[$i]}" 2>/dev/null || kill -KILL "${PIDS[$i]}" 2>/dev/null || true
    done
    for pid in "${STREAM_PIDS[@]}"; do
        kill -TERM "$pid" 2>/dev/null || true
    done
}

on_term() {
    log "Signal received, shutting down."
    cleanup
    exit 0
}
trap on_term TERM INT

# ---------------------------------------------------------------------------
# 1. Engine
# ---------------------------------------------------------------------------
log "Starting llama-omni-server on 127.0.0.1:$ENGINE_PORT (Vulkan/CPU)..."
start_service engine "$ENGINE_BIN" "${ENGINE_ARGS[@]}"

if ! wait_http "http://127.0.0.1:$ENGINE_PORT/health" 60 "llama-omni-server"; then
    log "Engine log tail:"
    tail -n 60 "$LOG_DIR/engine.log" >&2 || true
    cleanup
    exit 1
fi
check_alive || { cleanup; exit 1; }

# Preload the model once (the worker's session init timeout is 30s, while
# loading the ~25 GB model takes longer; subsequent sessions reuse this octx).
PRELOAD_PAYLOAD='{"media_type":2,"duplex_mode":true,"use_tts":true,"fc_mode":false,"vision_backend":"metal","vision_coreml_model_path":"","output_dir":"/var/lib/minicpm/output"}'
log "Loading model (omni_init); first start can take several minutes..."
preload_code=$(curl -sS -o "$LOG_DIR/preload.json" -w '%{http_code}' \
    --max-time "${PRELOAD_TIMEOUT:-900}" \
    -H 'Content-Type: application/json' \
    -d "$PRELOAD_PAYLOAD" \
    "http://127.0.0.1:$ENGINE_PORT/v1/stream/omni_init" || true)
if [ "$preload_code" != "200" ] || ! python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d.get("success") else 1)' "$LOG_DIR/preload.json" 2>/dev/null; then
    log "omni_init failed (HTTP ${preload_code:-none}):"
    head -c 1000 "$LOG_DIR/preload.json" >&2 2>/dev/null || true
    echo >&2
    log "Engine log tail:"
    tail -n 80 "$LOG_DIR/engine.log" >&2 || true
    cleanup
    exit 1
fi
log "Model loaded successfully."

# ---------------------------------------------------------------------------
# 2. Gateway + worker
# ---------------------------------------------------------------------------
log "Starting gateway on 127.0.0.1:$GATEWAY_PORT (internal $GATEWAY_INTERNAL_PORT)..."
start_service gateway "$BRIDGE_PY" /app/cpp/gateway.py \
    --host 127.0.0.1 --port "$GATEWAY_PORT" \
    --internal-host 127.0.0.1 --internal-port "$GATEWAY_INTERNAL_PORT" --http

if ! wait_http "http://127.0.0.1:$GATEWAY_PORT/health" 30 "gateway"; then
    cleanup
    exit 1
fi

log "Starting worker on 127.0.0.1:$WORKER_PORT..."
start_service worker "$BRIDGE_PY" /app/cpp/worker.py \
    --host 127.0.0.1 --port "$WORKER_PORT" \
    --backend-server-url "http://127.0.0.1:$ENGINE_PORT" \
    --gateway-url "http://127.0.0.1:$GATEWAY_INTERNAL_PORT" \
    --worker-id local-cpp --gpu-group local

registered=0
for ((i = 0; i < 240; i++)); do
    if ! check_alive; then
        cleanup
        exit 1
    fi
    if curl -fsS --max-time 2 "http://127.0.0.1:$GATEWAY_PORT/health" 2>/dev/null | \
        python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin).get("workers", 0) >= 1 else 1)' 2>/dev/null; then
        registered=1
        break
    fi
    sleep 0.5
done
if [ "$registered" -ne 1 ]; then
    log "Worker failed to register with gateway."
    tail -n 40 "$LOG_DIR/worker.log" >&2 || true
    cleanup
    exit 1
fi
wait_http "http://127.0.0.1:$WORKER_PORT/health" 15 "worker" || { cleanup; exit 1; }
log "Worker registered and ready."

# ---------------------------------------------------------------------------
# 3. Web app (vite preview + gallery scene service)
# ---------------------------------------------------------------------------
FRONTEND_ARGS=("$FRONTEND_MODE" "$PAGE_PORT" "ws://127.0.0.1:$GATEWAY_PORT/v1/realtime")
if [ "${ENABLE_FC:-0}" != "1" ]; then
    FRONTEND_ARGS+=(--disable-fc)
fi
log "Starting MiniCPM-o-Demo web app ($FRONTEND_MODE mode, port $PAGE_PORT)..."
cd /app/app
export SERVE_HOST=0.0.0.0
start_service web ./start.sh "${FRONTEND_ARGS[@]}"

# Wait for the page server (vite build takes a few seconds on first start)
page_url="http://127.0.0.1:$PAGE_PORT/"
if [ "$FRONTEND_MODE" = "lan" ]; then
    for ((i = 0; i < 480; i++)); do
        if ! check_alive; then
            cleanup
            exit 1
        fi
        if curl -kfsS --max-time 2 -o /dev/null "https://127.0.0.1:$PAGE_PORT/" 2>/dev/null; then
            page_url="https://127.0.0.1:$PAGE_PORT/"
            break
        fi
        sleep 0.25
    done
else
    wait_http "http://127.0.0.1:$PAGE_PORT/" 120 "web app" || { cleanup; exit 1; }
fi
log "============================================================================"
if [ "$FRONTEND_MODE" = "lan" ]; then
    log "MiniCPM-o 5.5 stack is READY (HTTPS, self-signed certificate)"
else
    log "MiniCPM-o 5.5 stack is READY"
fi
log "Open the web UI from the host (see the URL printed by container/run.sh)."
log "============================================================================"

# ---------------------------------------------------------------------------
# Supervise
# ---------------------------------------------------------------------------
while true; do
    if ! check_alive; then
        for i in "${!PIDS[@]}"; do
            if ! kill -0 "${PIDS[$i]}" 2>/dev/null; then
                log "Tail of ${NAMES[$i]} log:"
                tail -n 40 "$LOG_DIR/${NAMES[$i]}.log" >&2 || true
            fi
        done
        cleanup
        exit 1
    fi
    sleep 2 &
    wait $! || true
done
