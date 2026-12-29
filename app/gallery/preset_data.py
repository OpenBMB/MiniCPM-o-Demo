"""从场景预设文件中抽取默认 system prompt 与工具定义。"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any, Literal, Sequence

from pydantic import BaseModel, ConfigDict, Field


class FunctionDefinition(BaseModel):
    """OpenAI ``tools[].function``，字段与 minicpm_o5_sdk 的同名类型一致（这里只做格式校验）。"""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    description: str | None = None
    parameters: dict[str, Any] = Field(default_factory=dict)
    strict: bool | None = None


class ToolDefinition(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    type: Literal["function"] = "function"
    function: FunctionDefinition


class TextSegment(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["text"] = "text"
    text: str


class SystemContent(BaseModel):
    """有序 system segments（段序不可重排）与工具定义。"""

    model_config = ConfigDict(extra="forbid", frozen=True)

    segments: list[TextSegment] = Field(default_factory=list)
    tools: list[ToolDefinition] = Field(default_factory=list)

    def as_json(self) -> dict[str, Any]:
        # 工具里没声明的字段（description / strict）不补 null。
        return {
            "segments": [segment.model_dump(mode="json") for segment in self.segments],
            "tools": [tool.model_dump(mode="json", exclude_none=True) for tool in self.tools],
        }


class PresetDefaults(BaseModel):
    """从一条场景预设投影出的默认 system。"""

    default_system: SystemContent = Field(default_factory=SystemContent)


def resolve_case_folder(*candidates: str | None) -> str | None:
    """按顺序返回第一个真实存在的目录；都不存在时返回 None。"""

    for candidate in candidates:
        if candidate and os.path.isdir(candidate):
            return candidate
    return None


def pick_default_case(case_folder: str | Path) -> str | None:
    """选默认 case：``preset.jsonl`` 优先，否则取目录里排序第一的 ``*.json``。"""

    preset_path = Path(case_folder) / "preset.jsonl"
    if preset_path.is_file():
        return str(preset_path)
    cases = sorted(
        str(path)
        for path in Path(case_folder).iterdir()
        if path.is_file() and path.suffix == ".json" and path.name != "selection_manifest.json"
    )
    return cases[0] if cases else None


def load_preset_structure(case_path: str | Path) -> dict[str, Any]:
    """读取单文件 JSON case，或 canonical Bundle 的首条 JSONL。"""

    path = Path(case_path)
    if path.suffix != ".jsonl":
        with path.open("r", encoding="utf-8") as file:
            structure = json.load(file)
    else:
        structure = None
        with path.open("r", encoding="utf-8") as file:
            for raw_line in file:
                line = raw_line.strip()
                if line:
                    structure = json.loads(line)
                    break
        if structure is None:
            raise ValueError(f"Preset JSONL 为空: {case_path}")
    if not isinstance(structure, dict):
        raise ValueError(f"Preset 必须是 JSON object: {case_path}")
    return structure


def extract_defaults_from_case(
    case_path: str | Path,
    *,
    structure: dict[str, Any] | None = None,
    fallback_tools: Sequence[ToolDefinition] = (),
) -> PresetDefaults:
    """从场景预设提取默认值，只保留文本段，段序原样保留。"""

    if structure is None:
        structure = load_preset_structure(case_path)

    system_segments: list[TextSegment] = []
    for segment in (structure.get("system", {}) or {}).get("segments", []) or []:
        if segment.get("kind") == "text":
            text = segment.get("text")
            if isinstance(text, str):
                system_segments.append(TextSegment(text=text))

    tools = (structure.get("system", {}) or {}).get("tools")
    if not isinstance(tools, list) or not tools:
        tools = structure.get("tools")
    if not isinstance(tools, list) or not tools:
        typed_tools = list(fallback_tools)
    else:
        typed_tools = [ToolDefinition.model_validate(tool) for tool in tools]

    return PresetDefaults(
        default_system=SystemContent(segments=system_segments, tools=typed_tools),
    )


def load_scene_presets(
    root: Path, bundles: dict[str, tuple[str, str]]
) -> dict[str, Any]:
    """读取各 preset 的正文与完整工具定义；不可读时报告错误。"""
    presets: dict[str, Any] = {}
    for preset_id, (bundle, language) in bundles.items():
        source = root / bundle
        try:
            case_path = pick_default_case(source)
            if case_path is None:
                raise FileNotFoundError(f"{source} 下没有场景预设")
            extracted = extract_defaults_from_case(case_path)
            presets[preset_id] = {
                "source": str(source),
                "language": language,
                "system": extracted.default_system.as_json(),
            }
        except Exception as exc:  # noqa: BLE001 单份预设不可读时保留其他可用预设
            logging.getLogger("gallery").warning("preset %s 不可用: %s", preset_id, exc)
            presets[preset_id] = {"source": str(source), "error": f"{type(exc).__name__}: {exc}"}
    return presets
