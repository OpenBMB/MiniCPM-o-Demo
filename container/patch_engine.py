#!/usr/bin/env python3
"""Patch llama.cpp-omni for integrated-GPU Vulkan and CPU audio support.

Changes to tools/omni/audition.cpp:
  * also try GGML_BACKEND_DEVICE_TYPE_IGPU when no discrete GPU is found,
    so the APM/whisper encoder uses Vulkan on Intel/AMD integrated GPUs
    instead of falling back to CPU.
  * cast F16 conv1d weights to F32 before conv, because the ggml CPU
    MUL_MAT path rejects F16 x F16 operands (and the conv helper passes
    the weight as src1).
"""

import sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "/src")
path = root / "tools/omni/audition.cpp"
text = path.read_text()

old_backend = """            if (!backend) {
                backend = ggml_backend_init_by_type(GGML_BACKEND_DEVICE_TYPE_GPU, nullptr);
            }
"""
new_backend = """            if (!backend) {
                backend = ggml_backend_init_by_type(GGML_BACKEND_DEVICE_TYPE_GPU, nullptr);
            }
            if (!backend) {
                // Integrated GPUs are reported as IGPU, not GPU.
                backend = ggml_backend_init_by_type(GGML_BACKEND_DEVICE_TYPE_IGPU, nullptr);
            }
"""
if old_backend not in text:
    raise SystemExit("audition.cpp: GPU backend init block not found")
text = text.replace(old_backend, new_backend, 1)

old_conv1 = "            cur = ggml_conv_1d_ph(ctx0, model.whisper_e_conv_1_w, cur, 1, 1);"
new_conv1 = """            ggml_tensor * conv_w1 = model.whisper_e_conv_1_w->type == GGML_TYPE_F16
                ? ggml_cast(ctx0, model.whisper_e_conv_1_w, GGML_TYPE_F32)
                : model.whisper_e_conv_1_w;
            cur = ggml_conv_1d_ph(ctx0, conv_w1, cur, 1, 1);"""
if old_conv1 not in text:
    raise SystemExit("audition.cpp: conv1 call not found")
text = text.replace(old_conv1, new_conv1, 1)

old_conv2 = "            cur = ggml_conv_1d_ph(ctx0, model.whisper_e_conv_2_w, cur, 2, 1);"
new_conv2 = """            ggml_tensor * conv_w2 = model.whisper_e_conv_2_w->type == GGML_TYPE_F16
                ? ggml_cast(ctx0, model.whisper_e_conv_2_w, GGML_TYPE_F32)
                : model.whisper_e_conv_2_w;
            cur = ggml_conv_1d_ph(ctx0, conv_w2, cur, 2, 1);"""
if old_conv2 not in text:
    raise SystemExit("audition.cpp: conv2 call not found")
text = text.replace(old_conv2, new_conv2, 1)

path.write_text(text)
print("patched", path)
