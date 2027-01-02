"""Standalone 材料问答与选择性回应的任务正文预设。"""

import os
from pathlib import Path
from typing import Any

from gallery.preset_data import load_scene_presets

PACKAGED_STANDALONE_DATA_ROOT = Path(__file__).resolve().parents[2] / "assets/scene-presets/standalone"
STANDALONE_ROOT = Path(os.environ.get("STANDALONE_DATA_ROOT") or PACKAGED_STANDALONE_DATA_ROOT)
PRESET_BUNDLES: dict[str, tuple[str, str]] = {
    "zh_think": ("zh_think", "zh"),
    "en_general": ("en_general", "en"),
    "zh_duplexctl_think": ("zh_duplexctl_think", "zh"),
    "en_duplexctl_think": ("en_duplexctl_think", "en"),
}


def standalone_presets() -> dict[str, Any]:
    return load_scene_presets(STANDALONE_ROOT, PRESET_BUNDLES)
