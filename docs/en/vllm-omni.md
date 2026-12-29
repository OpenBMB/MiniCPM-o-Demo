# Run MiniCPM-o 4.5 on Apple Silicon

This setup was tested on an M2 Max with 64 GB of memory. Install and select
[full Xcode](https://github.com/vllm-project/vllm-metal/blob/v0.36.0/docs/CONTRIBUTING.md#development-setup).

## Start the model server

If you already run the demo, update the model server too. The `omni` extra
in vLLM-Metal v0.36.0 installs vLLM-Omni 0.36.0rc1, which preserves
conversation context across interruptions. The model can still return
to the interrupted topic in its next answer.

The `sed` command updates two imports in the local Metal checkout because
Omni moved its model runners from `worker_v2` to `worker`.

```bash
git clone --branch v0.36.0 https://github.com/vllm-project/vllm-metal.git
cd vllm-metal
./install.sh
source .venv-vllm-metal/bin/activate
VLLM_OMNI_TARGET_DEVICE=cpu uv pip install -e '.[omni]' onnxruntime

sed -i '' 's/^from vllm_omni\.worker_v2\./from vllm_omni.worker./' vllm_metal/pytorch_backend/omni.py

hf download istupakov/silero-vad-onnx silero_vad.onnx \
  --revision 8b14476858ef240c50b3884bb38cc67290c1cc70

VLLM_METAL_BACKEND=mps PYTORCH_ENABLE_MPS_FALLBACK=0 vllm-omni serve \
  openbmb/MiniCPM-o-4_5 --omni \
  --deploy-config vllm_metal/pytorch_backend/deploy/minicpmo_4_5_mps.yaml \
  --host 127.0.0.1 --port 8097
```

Wait for `Application startup complete`. The server can log
`trust_remote_code` errors during startup and still reach this point.

## Start the gateway

In a second terminal, install the [gateway dependencies](../../docker/Dockerfile.gateway)
and run this from the demo repository.

```bash
python gateway.py --host 127.0.0.1 --port 8006 --http \
  --vllm-omni-url ws://127.0.0.1:8097/v1/realtime
```

Open [Audio Full-Duplex](http://127.0.0.1:8006/audio_duplex) for voice or
[Omnimodal Full-Duplex](http://127.0.0.1:8006/omni) for camera and voice.
The browser connects directly to the WebSocket URL. For HTTPS pages, use a
`wss://` address the browser can reach.

Only these two desktop pages support vLLM-Omni. Use the provider backend
for mobile, the Realtime API demo, Turn-based Chat, Half-Duplex Audio,
independent TTS reference audio, HD vision or server-side save/share.
