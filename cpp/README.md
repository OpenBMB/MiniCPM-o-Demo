# Local C++ Bridge

This directory provides a minimal Python bridge for running the demo against a local `llama.cpp-omni` server. The gateway selects an idle worker and forwards WebSocket frames. The worker translates the demo `session.init` and `input.append` frames into the `llama.cpp-omni` backend protocol.

## Start

Start the `llama.cpp-omni` server and call `/v1/stream/omni_init` as described in its local deployment guide (default backend: `http://127.0.0.1:19095`).

Install the bridge dependencies in a virtual environment, then start the gateway and worker:

```bash
python cpp/gateway.py \
  --host 127.0.0.1 --port 8066 \
  --internal-host 127.0.0.1 --internal-port 8067

python cpp/worker.py \
  --host 127.0.0.1 --port 22465 \
  --backend-server-url http://127.0.0.1:19095 \
  --gateway-url http://127.0.0.1:8067
```

Start the Playground against the gateway:

```bash
cd app
./start.sh local 9529 ws://127.0.0.1:8066/v1/realtime --disable-fc
```

The local C++ backend supports duplex audio/video speech. It does not provide tool-calling FC support, so `--disable-fc` is recommended.

## Manual worker registration

The worker registers itself periodically when `--gateway-url` is provided. Manual registration uses the same payload:

```bash
curl -X PUT http://127.0.0.1:8067/internal/workers/local-cpp \
  -H 'Content-Type: application/json' \
  -d '{
    "endpoint": "127.0.0.1:22465",
    "model_id": "MiniCPM-o-5.5",
    "gpu_group": "local",
    "labels": {"runtime": "cpp"},
    "capabilities": ["chat", "streaming", "audio_duplex", "omni_duplex"]
  }'
```
