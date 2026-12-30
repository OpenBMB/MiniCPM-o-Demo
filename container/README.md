# Podman / Docker container

Run the full MiniCPM-o 5.5 local stack in one container:

```
Browser (http://localhost:9529)
  -> web app (Vite preview + gallery scene service)
  -> gateway :8066 / internal :8067
  -> worker :22465
  -> llama-omni-server :19095 (Vulkan / CPU)
```

The model directory is mounted read-only at `/models`; weights are not copied
into the image. The web UI uses the same-origin `/v1` and `/e` proxy paths, so
no API key is needed and no cloud service is contacted.

The engine is built from `llama.cpp-omni` during the image build. The build
stage pins a tested `llama.cpp-omni` commit; override it with
`LLAMA_OMNI_REF` when needed.

## Requirements

- Podman or Docker
- Linux x86_64 or arm64 host
- About 30 GB RAM recommended for interactive camera/audio sessions
- Optional `/dev/dri` render device for Vulkan acceleration (otherwise the
  engine runs on CPU and is very slow)

## Model files

The mounted directory must contain the MiniCPM-o 5.5 GGUF layout:

```
models/
├── MiniCPM-o-5_5-Q4_K_M.gguf           # or Q8_0
├── audio/MiniCPM-o-5_5-audio-F16.gguf
├── vision/MiniCPM-o-5_5-vision-F16.gguf
├── tts/MiniCPM-o-5_5-tts-F16.gguf
├── tts/MiniCPM-o-5_5-projector-F16.gguf
└── token2wav-gguf/
    ├── encoder.gguf
    ├── flow_matching.gguf
    ├── flow_extra.gguf
    ├── causal_hift.gguf
    └── prompt_cache.gguf               # 5-step cache
```

Use the 5-step `prompt_cache.gguf`; the 10-step cache fails at initialization.
See the [llama.cpp-omni local deployment guide](https://github.com/tc-mb/llama.cpp-omni/blob/master/docs/SKILL.md)
for the model download commands.

## Build and run

```bash
# build the image (auto-detects podman, then docker)
./container/build.sh

# run in the background with a local model directory
MODELS_DIR=/path/to/models ./container/run.sh --detach

# follow logs
podman logs -f minicpm-o-demo    # or: docker logs -f minicpm-o-demo
```

Or with Compose (Podman or Docker):

```bash
cp .env.example .env             # then set MODELS_DIR in .env
podman compose up -d --build     # or: docker compose up -d --build
podman compose logs -f           # or: docker compose logs -f
podman compose down              # or: docker compose down
```

The Compose file reads `MODELS_DIR` from the gitignored `.env` file and mounts
it read-only at `/models`. It accepts the same overrides listed below
(`PORT`, `MEMORY`, `NGL`, `THREADS`, `BIND_IP`, `FRONTEND_MODE`, etc.) plus
`LLAMA_OMNI_REPO` and `LLAMA_OMNI_REF` for the image build. Note that
`podman-compose` 1.6.0 ignores `memswap_limit` and uses Podman's default swap
allowance; use `container/run.sh` if strict swap disabling is needed. Docker
Compose honors `memswap_limit`.

Open <http://localhost:9529>. `localhost` is a secure context, so microphone
and camera work over plain HTTP.

Stop with `podman stop minicpm-o-demo` or `docker stop minicpm-o-demo`.

### Options

`container/run.sh` flags:

| Flag | Effect |
|---|---|
| `--build` | rebuild the image first |
| `--detach`, `-d` | run in background |
| `--lan` | serve HTTPS on the LAN (`https://<host-ip>:9529`, self-signed certificate) |

Environment overrides for `container/run.sh`:

| Variable | Default | Meaning |
|---|---|---|
| `MODELS_DIR` | `~/models` | host model directory mounted at `/models` (read-only) |
| `PORT` | `9529` | host page port |
| `MEMORY` | `25g` | container memory limit (swap disabled) |
| `NGL` | `0` | LLM GPU layers (`0` = CPU; tested safe default) |
| `THREADS` | `8` | CPU threads for llama.cpp |
| `CTX_SIZE` | `16384` | context size |
| `BATCH` / `UBATCH` | `2048` / `512` | prompt batch sizes |
| `ENABLE_FC` | `0` | set `1` to enable FC mode in the UI |
| `MODEL_GGUF` | auto | explicit LLM GGUF path inside `/models` |
| `CONTAINER_ENGINE` | auto | `podman` or `docker` |
| `IMAGE` | `localhost/minicpm-o-demo:latest` | image name |

`container/build.sh` also accepts `LLAMA_OMNI_REPO` and `LLAMA_OMNI_REF` to
override the engine source repository or commit.

Engine tuning variables from `llama.cpp-omni` (`OMNI_TTS_RETRY_FIRST`,
`OMNI_O5_WINDOW_MODE`, `OMNI_O5_EAGER_PCM`, `OMNI_O5_AUDIO_GRACE_MS`,
`OMNI_O5_REQUIRE_PROMPT_CACHE`, `SEED`, `PRELOAD_TIMEOUT`,
`ENGINE_EXTRA_ARGS`) can be set in the environment and are passed through.

## GPU and memory notes

- With the default `NGL=0`, the main LLM runs on CPU while the vision/audio
  encoder uses Vulkan on the passed `/dev/dri` device when available.
- The Token2Wav flow model may log `initialization failed; retrying on CPU`
  at startup and then run on CPU; this fallback is expected.
- The container disables swap. On a 30 GiB host, `MEMORY=25g` keeps the hot
  model pages resident during camera sessions; `18g` caused page-cache
  thrashing and very slow prefill. Lower `MEMORY` on smaller hosts and expect
  slower prefill.
- One session runs at a time; an open browser tab keeps the worker occupied.
- Full GPU offload (`NGL=99`) is not recommended because the iGPU shares
  system memory with the host and model + KV cache may exceed available RAM.

## Health checks

From the host (page port is the only published port):

```bash
curl -s http://127.0.0.1:9529/v1/models
curl -s http://127.0.0.1:9529/v1/info
curl -sI http://127.0.0.1:9529/
```

Internal services are bound to loopback inside the container:

```bash
podman exec minicpm-o-demo curl -s http://127.0.0.1:19095/health
podman exec minicpm-o-demo curl -s http://127.0.0.1:8066/health
podman exec minicpm-o-demo curl -s http://127.0.0.1:22465/health
```

## Container patches

- `container/patch_engine.py` applies two fixes to `tools/omni/audition.cpp`:
  - fall back to `GGML_BACKEND_DEVICE_TYPE_IGPU` when no discrete GPU is
    present, so AMD/Intel integrated GPUs use Vulkan for the audio encoder;
  - cast F16 conv1d weights to F32 before `ggml_conv_1d_ph` because the CPU
    `MUL_MAT` path rejects F16 x F16.
- `container/patch_serve.py` lets `app/scripts/serve.sh` bind `SERVE_HOST`
  (used as `0.0.0.0` inside the container) and adds `PUBLIC_SAN` to the
  self-signed certificate SANs for `--lan`.
