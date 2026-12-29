"""Read a demo session's system content out of a scene preset case.

The task text, tools and UnitPolicy come from a case in the bundle, verbatim.
Only the system prefix is prepended by the caller, because the bundle does not
contain it.

The bundle carries both ``show_card`` schemas: one takes a card object, and the
other also accepts a card_id. The v1 and v2 demo pages each select a case
matching their own payload shape.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

PRESET_FILENAME = "preset.jsonl"

CardSchema = Literal["card", "card_id"]


@dataclass(frozen=True)
class CaseSystem:
    """One case's system content, resolved for Semantic Realtime API v3."""

    data_id: str
    task_text: str
    tools: List[Dict[str, Any]]
    unit_policy: Dict[str, Any]


def _card_schema_of(tools: List[Dict[str, Any]]) -> Optional[CardSchema]:
    """Report which ``show_card`` shape a case's tools declare."""

    for tool in tools:
        function = tool.get("function") or {}
        if function.get("name") != "show_card":
            continue
        properties = (function.get("parameters") or {}).get("properties") or {}
        return "card_id" if "card_id" in properties else "card"
    return None


def load_case_system(
    bundle_dir: str | Path,
    *,
    card_schema: CardSchema = "card",
    data_id: Optional[str] = None,
) -> CaseSystem:
    """Load one case's system content verbatim from a preset bundle.

    Args:
        bundle_dir: Directory holding ``preset.jsonl``.
        card_schema: Which ``show_card`` shape the calling page speaks. The first
            case declaring it wins, so the demo never sends a tool manifest the
            page cannot execute.
        data_id: Pin an exact case instead of taking the first match. Use this
            when a run has to be reproducible against a named case.

    Returns:
        The case's task text, tools and UnitPolicy, all exactly as stored —
        no reformatting, no re-stamping of the session time.

    Raises:
        FileNotFoundError: If the bundle or its preset file is missing.
        ValueError: If no case matches, or a matching case lacks the text
            segment the v3 system layout needs.
    """

    root = Path(bundle_dir)
    preset_file = root / PRESET_FILENAME
    if not preset_file.is_file():
        raise FileNotFoundError(f"preset bundle 缺少 {PRESET_FILENAME}: {root}")

    with preset_file.open(encoding="utf-8") as stream:
        for line in stream:
            line = line.strip()
            if not line:
                continue
            case = json.loads(line)
            if data_id is not None and case.get("data_id") != data_id:
                continue
            system = case.get("system") or {}
            tools = list(system.get("tools") or [])
            if data_id is None and _card_schema_of(tools) != card_schema:
                continue

            task_text: Optional[str] = None
            for segment in system.get("segments") or []:
                if segment.get("kind") == "text" and segment.get("text"):
                    task_text = segment["text"]
            if task_text is None:
                raise ValueError(f"case {case.get('data_id')!r} 缺少 system 任务正文")

            unit_policy = case.get("unit_policy")
            if not isinstance(unit_policy, dict) or not unit_policy:
                raise ValueError(f"case {case.get('data_id')!r} 缺少 unit_policy")

            return CaseSystem(
                data_id=str(case.get("data_id") or ""),
                task_text=task_text,
                tools=tools,
                unit_policy=unit_policy,
            )

    if data_id is not None:
        raise ValueError(f"bundle {root} 中没有 data_id={data_id!r} 的 case")
    raise ValueError(f"bundle {root} 中没有 show_card={card_schema!r} 的 case")
