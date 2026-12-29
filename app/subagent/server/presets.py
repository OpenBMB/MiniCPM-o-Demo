"""SubAgent 各版本的任务正文与完整工具定义。

统一前缀由前端拼接，这里只读取上下文，不参与工具执行或任务调度。
"""

import os
from pathlib import Path
from typing import Any

from gallery.preset_data import load_scene_presets

PACKAGED_SUBAGENT_DATA_ROOT = Path(__file__).resolve().parents[2] / "assets/scene-presets/subagent"
SUB_AGENT_ROOT = Path(os.environ.get("SUBAGENT_DATA_ROOT") or PACKAGED_SUBAGENT_DATA_ROOT)

PRESET_BUNDLES: dict[str, tuple[str, str]] = {
    "subagent_zh_nothink": ("subagent_zh_nothink", "zh"),
    "subagent_zh_think": ("subagent_zh_think", "zh"),
    "subagent_en_nothink": ("subagent_en_nothink", "en"),
    "subagent_en_think": ("subagent_en_think", "en"),
}


def subagent_presets() -> dict[str, Any]:
    return load_scene_presets(SUB_AGENT_ROOT, PRESET_BUNDLES)
