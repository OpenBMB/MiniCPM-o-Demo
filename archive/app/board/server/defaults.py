"""board 场景的默认值：从场景预设抽 system / tools。"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

from gallery.preset_data import (
    FunctionDefinition,
    PresetDefaults,
    ToolDefinition,
    extract_defaults_from_case,
    pick_default_case,
    resolve_case_folder,
)

logger = logging.getLogger("gallery.board")

# 场景服务自己的配置：board 默认 system 取自哪份场景预设。
PACKAGED_BOARD_CASE_FOLDER = Path(__file__).resolve().parents[2] / "assets/scene-presets/board"
CASE_FOLDER_CANDIDATES = (
    os.environ.get("BOARD_CASE_FOLDER"),
    str(PACKAGED_BOARD_CASE_FOLDER),
)


def display_object_tool_default() -> ToolDefinition:
    """case 自身没声明 tools 时的兜底工具定义。"""

    return ToolDefinition(
        function=FunctionDefinition(
            name="display_object_on_board",
            description=(
                "Display a named concrete object on the visual board so the user can see it. "
                "Use only for concrete, visualizable objects mentioned in user speech."
            ),
            parameters={
                "type": "object",
                "properties": {"name": {"type": "string"}},
                "required": ["name"],
            },
        )
    )


def board_defaults() -> dict[str, Any]:
    """Board 专属 defaults；场景服务会把通用字段合并进来。

    返回:
        ``case_folder`` / ``default_case_path`` / ``default_system``；
        case 目录不可用时给出可用的兜底（只有工具定义）。
    """

    case_folder = resolve_case_folder(*CASE_FOLDER_CANDIDATES)
    default_case_path = None
    defaults = PresetDefaults(
        default_system={"segments": [], "tools": [display_object_tool_default()]}
    )
    if case_folder:
        default_case_path = pick_default_case(case_folder)
        if default_case_path is not None:
            try:
                defaults = extract_defaults_from_case(
                    default_case_path, fallback_tools=(display_object_tool_default(),)
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "[board] 无法从 %s 抽取默认值: %s: %s",
                    default_case_path,
                    type(exc).__name__,
                    exc,
                )
    return {
        "case_folder": case_folder,
        "default_case_path": default_case_path,
        "default_system": defaults.default_system.as_json(),
    }
