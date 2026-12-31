"""uicard 场景：系统提示、工具清单与工具执行都取自场景预设。

链路::

    模型 tool_call ──(浏览器 onToolCallDone)──▶ POST /api/demos/uicard/tools/execute
                                               └─ tools/v2.py 真调高德 / Tavily / SERP
    浏览器拿到结果：content → input.tool_result 回灌给模型；cards → 页面的卡片注册表（模型看不到）

天气与地图的卡片由工具拼好、只把编号给模型；模型调 ``show_card({"card_id":"m1"})`` 时页面按编号查注册表。
``get_client_location`` 用浏览器的真实位置（页面放在 ``options.client_location`` 里），没有时退回配置里的固定位置。

部署配置：
- ``AGENT_TOOLS_CONFIG``：密钥与接口配置文件（仓库外；默认 ``<仓库>/configs/agent_tools.json``）。没配 key 的工具不暴露给模型。
- ``AGENT_TOOLS_CASE_BUNDLE`` / ``AGENT_TOOLS_CASE_DATA_ID``：换用别的预设（默认用本目录自带的 ``case-bundle``）。
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, HTTPException

from gallery import scene
from uicard.server.tools.config import configuration_status, map_display_config, tool_config
from uicard.server.tools.definitions import with_tavily_search
from uicard.server.tools.english_task import english_task_text
from uicard.server.tools.english_tools import english_tools
from uicard.server.tools.italian_task import italian_task_text
from uicard.server.tools.italian_tools import italian_tools
from uicard.server.tools.preset_case import load_case_system
from uicard.server.tools.v2 import execute_tool_v2

BUNDLE_DIR = Path(__file__).resolve().parent / "case-bundle"
PRESET_ID = "uicard"
PRESET_ID_EN = "uicard_en"
PRESET_ID_IT = "uicard_it"

router = APIRouter()


def _case_bundle() -> Path:
    return Path(os.environ.get("AGENT_TOOLS_CASE_BUNDLE") or BUNDLE_DIR)


def _tool_has_key(name: str) -> bool:
    return bool(str(tool_config(name).get("api_key") or "").strip())


def _available_tools(tools: list[dict[str, Any]], provider: str) -> list[dict[str, Any]]:
    enabled = {"show_card"}
    if _tool_has_key("amap_weather"):
        enabled.add("amap_weather")
    if _tool_has_key("map_search"):
        enabled.update({"map_search", "get_client_location"})
    search_tool = "serp_google_search" if provider == "serp" else "tavily_search"
    if _tool_has_key(search_tool):
        enabled.add(search_tool)
    return [
        tool
        for tool in tools
        if (tool.get("function") or {}).get("name") in enabled
    ]


def _select_search_provider(requested: str) -> str:
    preferred = "serp" if requested == "serp" else "tavily"
    fallback = "tavily" if preferred == "serp" else "serp"
    for provider in (preferred, fallback):
        tool_name = "serp_google_search" if provider == "serp" else "tavily_search"
        if _tool_has_key(tool_name):
            return provider
    return preferred


def uicard_presets() -> dict[str, Any]:
    """uicard 的中文、英文与意大利语 preset：任务正文与 tools；统一前缀与会话时间由前端拼上。

    取 bundle 里第一条 show_card 收 card_id 的样本，把 serp_google_search
    按 AGENT_SEARCH_PROVIDER 优先选择 SERP 或 tavily_search；首选没有 key 时
    自动使用另一个已配置 key 的搜索工具，并过滤掉其余未配置 key 的工具
    （show_card 始终保留）。某份数据不可读时记为 ``{"error"}``，不静默回退。
    """

    bundle = _case_bundle()
    try:
        case = load_case_system(
            bundle,
            card_schema="card_id",
            data_id=(os.environ.get("AGENT_TOOLS_CASE_DATA_ID") or "").strip() or None,
        )
    except (FileNotFoundError, ValueError) as exc:
        return {PRESET_ID: {"source": str(bundle), "error": f"{type(exc).__name__}: {exc}"}}
    provider = os.environ.get("AGENT_SEARCH_PROVIDER", "tavily").strip().lower()
    if provider not in {"serp", "tavily"}:
        raise ValueError("AGENT_SEARCH_PROVIDER must be serp or tavily")
    effective_provider = _select_search_provider(provider)
    tools = with_tavily_search(case.tools) if effective_provider == "tavily" else case.tools
    tools = _available_tools(tools, effective_provider)
    presets: dict[str, Any] = {
        PRESET_ID: {
            "source": str(bundle),
            "data_id": case.data_id,
            "system": {
                "segments": [{"kind": "text", "text": case.task_text}],
                "tools": tools,
            },
        }
    }
    # 英文模式：同一份工具（说明逐句译成英文），任务正文是中文正文的逐句英译。
    presets[PRESET_ID_EN] = {
        "source": str(bundle),
        "data_id": case.data_id,
        "system": {
            "segments": [{"kind": "text", "text": english_task_text()}],
            "tools": english_tools(tools),
        },
    }
    # 意大利语模式：与英文模式结构相同，工具说明和任务正文为意大利语。
    presets[PRESET_ID_IT] = {
        "source": str(bundle),
        "data_id": case.data_id,
        "system": {
            "segments": [{"kind": "text", "text": italian_task_text()}],
            "tools": italian_tools(tools),
        },
    }
    return presets


@scene(
    scene_id="uicard",
    title="MiniCPM-o · UI Card",
    router=router,
)
class UiCardScene:
    def defaults(self) -> dict[str, Any]:
        status = configuration_status()
        return {
            "uicard_presets": uicard_presets(),
            "uicard_tools_config": {
                "config_set": status["config_exists"],
                "config_path": status["config_path"],
                "configured": status["configured"],
            },
            "uicard_map_display": map_display_config(),
        }


@router.post("/tools/execute")
async def execute(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """浏览器旁路执行一次工具调用。

    请求体 ``{"name", "arguments", "tool_call_id", "options"}``；只有返回里的 ``content`` 回灌给模型。
    """

    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="tool name is required")
    arguments = payload.get("arguments")
    if isinstance(arguments, str):
        try:
            arguments = json.loads(arguments)
        except ValueError:
            arguments = {}
    if not isinstance(arguments, dict):
        arguments = {}
    options = payload.get("options")
    if not isinstance(options, (dict, type(None))):
        raise HTTPException(status_code=400, detail="options must be an object")
    result = await execute_tool_v2(name, arguments, options)
    result["name"] = name
    result["tool_call_id"] = payload.get("tool_call_id")
    return result
