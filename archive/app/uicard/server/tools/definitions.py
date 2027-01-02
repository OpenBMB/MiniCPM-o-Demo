"""Tool definitions and the default system content for the UI Card demo.

Both follow the preset's ``system.tools`` / ``system.segments[*].text``.
Keep them consistent: the tool manifest and the system text are part of the
model prefill, so changing them changes the inputs the model sees.
"""

from __future__ import annotations

import time
from typing import Any, Dict, List

# The preset stamps Beijing time into every session-time block.
_SESSION_TIME_UTC_OFFSET_SEC = 8 * 3600
_SESSION_TIME_ZONE_LABEL = "CST"
UI_CARD_SYSTEM_PREFIX_TEXT = (
    "你是一个全双工语音助手。请认真、高质量地回复用户的问题。"
    "请用高自然度的方式和用户聊天。你处于双工 Agent 模式：可以一边听、一边说；"
    "可以在 non_spoken_slot 中并行地思考与工具调用，并在 input_event_slot 中接收工具返回结果。"
    "你是一个语音助手。"
)
# A full slot-protocol shell.
SYSTEM_PREFIX_DUPLEX_FULL = (
    "你处于双工 Agent 模式，时间轴按约一秒一个的 unit 组织。"
    "你在 user_audio_slot 中接收当前 unit 的用户语音。"
    "若需要说话，则在 ai_spoken_slot 中作出 speak 决策并生成当前 unit 要说的文本；"
    "否则作出 listen 决策。你可以在 ai_non_spoken_slot 中生成 think 或 tool_call 内容；"
    "若无额外动作，则作出 no_action 决策。"
    "你在 input_event_slot 中接收工具返回结果或其他独立事件信息。"
    "\n"
)
# 中文 no-think + 垫话：不允许 think，需要工具时先说一句垫话。
SYSTEM_PREFIX_ZH_NOTHINK_FILLER = (
    "你处于双工 Agent 模式，时间轴按约一秒一个的 unit 组织。"
    "你在 user_audio_slot 中接收当前 unit 的用户语音。"
    "若你需要说话，则在 ai_spoken_slot 中作出 speak 决策并生成当前 unit 要说的文本；"
    "否则作出 listen 决策。"
    "在 ai_non_spoken_slot 中，你可以生成 tool_call 内容；但不允许生成 think 内容；"
    "若无额外动作则生成 no_action。"
    "你在 input_event_slot 中接收工具返回结果或其他独立事件信息。"
    "若无其他特殊要求，你需要遵循以下交互原则：用户说话时你不应该 speak。"
    "你应该在用户意图表达完毕的那个 unit 中开始回复用户；"
    "若用户意图无需工具调用即可回复，你应该仅在 ai_spoken_slot 中生成要说的文本；"
    "若用户的需求需要使用工具调用来实现，你在这个 unit 的 ai_spoken_slot 中开始生成一句简短的填充句表明收到任务，"
    "同时开始在这个 unit 的 ai_non_spoken_slot 中开始生成工具调用内容。"
    "\n"
)

# The shell is part of the preset configuration, so the deployment entry script
# names one here rather than the page guessing.
# Values are the exact text sent as segment 0, trailing newline included.
SYSTEM_PREFIXES: Dict[str, str] = {
    "persona": f"{UI_CARD_SYSTEM_PREFIX_TEXT}\n",
    "duplex_full": SYSTEM_PREFIX_DUPLEX_FULL,
    # 中文 no-think + 垫话，页面默认。
    "zh_nothink_filler": SYSTEM_PREFIX_ZH_NOTHINK_FILLER,
}
DEFAULT_SYSTEM_PREFIX_ID = "zh_nothink_filler"
UI_CARD_UNIT_POLICY = {
    "unit_sec": 1.0,
    "non_spoken_budgets_while_listening": [45],
    "non_spoken_budgets_while_speaking": [25],
    "prefill_second_per_unit": [0.2],
    "ai_tts_second_per_unit": [0.3],
    "decode_ms_per_step": [15.0],
    "ai_spoken_playback_delay_sec": 0.2,
    "spoken_prelook_sec": 0.3,
}


def tool_definitions() -> List[Dict[str, Any]]:
    """Return the five tool definitions in preset order."""

    return [
        {
            "type": "function",
            "function": {
                "name": "amap_weather",
                "description": (
                    "通过高德地图 API 按城市名或 adcode 查询实时天气或天气预报。"
                    "extensions=base 查实时天气，all 查预报。"
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "city": {"type": "string", "description": "城市名称或高德 adcode。"},
                        "extensions": {
                            "type": "string",
                            "description": "base 为实时天气，all 为天气预报。",
                        },
                    },
                    "required": ["city"],
                },
                "strict": None,
            },
        },
        {
            "type": "function",
            "function": {
                "name": "serp_google_search",
                "description": "通过 SERP.HK API 执行 Google 高级搜索。",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "搜索关键词。"},
                        "num": {"type": "integer", "description": "返回结果数量。"},
                    },
                    "required": ["query"],
                },
                "strict": None,
            },
        },
        {
            "type": "function",
            "function": {
                "name": "map_search",
                "description": (
                    "地图地点与路线工具。搜索地点用 search，搜索用户当前位置附近的地点用 nearby，"
                    "查询两地路线用 route。成功结果包含已组装好的 card 字段，必须将该字段原样传给 "
                    "show_card，不要改成普通文字列表卡片。"
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "operation": {"type": "string", "description": "search、nearby 或 route。"},
                        "query": {"type": "string", "description": "search/nearby 的地点或类别关键词。"},
                        "city": {"type": "string", "description": "可选城市名，用于消除地点歧义。"},
                        "latitude": {
                            "type": "number",
                            "description": "nearby 中心纬度，应先调用 get_client_location。",
                        },
                        "longitude": {
                            "type": "number",
                            "description": "nearby 中心经度，应先调用 get_client_location。",
                        },
                        "radius": {"type": "integer", "description": "附近搜索半径（米），默认 5000。"},
                        "origin": {"type": "string", "description": "route 起点名称或地址。"},
                        "destination": {"type": "string", "description": "route 终点名称或地址。"},
                        "origin_latitude": {"type": "number", "description": "可选起点纬度。"},
                        "origin_longitude": {"type": "number", "description": "可选起点经度。"},
                        "destination_latitude": {"type": "number", "description": "可选终点纬度。"},
                        "destination_longitude": {"type": "number", "description": "可选终点经度。"},
                        "mode": {
                            "type": "string",
                            "description": "driving、walking、transit 或 cycling。免费 OSRM 仅支持 driving。",
                        },
                        "limit": {"type": "integer", "description": "最多返回地点数，默认 5，最大 10。"},
                    },
                    "required": ["operation"],
                },
                "strict": None,
            },
        },
        {
            "type": "function",
            "function": {
                "name": "show_card",
                "description": (
                    "在对话中间渲染一个卡片。地点、附近搜索和路线结果必须用 map 卡片，"
                    "地图数据必须来自 map_search 工具；随后再用一句话简要口述结论。"
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "card": {
                            "type": "object",
                            "description": (
                                "卡片对象，必须含 type 字段，取值之一："
                                "hint/emoji/animation/score/stat/list/choice/custom；"
                                "其余字段依 type 而定。不要写颜色，只能用 tone 字段"
                                "（neutral/info/success/warning/danger/brand）。"
                                '示例（比分）：{"type":"score","title":"英超","status":"第78分钟",'
                                '"home":{"name":"曼城","score":2},"away":{"name":"阿森纳","score":1},'
                                '"note":"哈兰德梅开二度"}'
                            ),
                            "properties": {
                                "type": {
                                    "type": "string",
                                    "enum": [
                                        "hint",
                                        "emoji",
                                        "animation",
                                        "score",
                                        "stat",
                                        "list",
                                        "choice",
                                        "custom",
                                        "weather",
                                        "map",
                                    ],
                                }
                            },
                            "required": ["type"],
                        }
                    },
                    "required": ["card"],
                },
                "strict": None,
            },
        },
        {
            "type": "function",
            "function": {
                "name": "get_client_location",
                "description": "按需请求手机当前前台位置。仅用于附近搜索或以当前位置为起点的路线查询。",
                "parameters": {"type": "object", "properties": {}, "required": []},
                "strict": None,
            },
        },
    ]


def tavily_search_definition() -> Dict[str, Any]:
    """The native Tavily tool, as written into ``system.tools``.

    ``description`` and ``parameters`` are copied verbatim from the preset
    schema; the tool list is part of the prefill, so any rewording changes the
    expected inputs. ``strict`` follows this file's
    other entries.
    """

    return {
        "type": "function",
        "function": {
            "name": "tavily_search",
            "description": (
                "通过 Tavily API 执行联网搜索，返回若干条网页结果（标题、网址、相关段落摘要、相关度分）。"
                "不支持 Google 的 site: 等高级语法，要限定站点请用 include_domains。"
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "搜索关键词。用自然的关键词组合，不要写 site:、OR 这类高级语法。",
                    },
                    "topic": {
                        "type": "string",
                        "enum": ["general", "news"],
                        "description": (
                            "general 为普通网页搜索（默认）；news 为新闻搜索，查最近发生的事、最新动态时用，"
                            "返回的每条结果会带 published_date。"
                        ),
                    },
                    "time_range": {
                        "type": "string",
                        "enum": ["day", "week", "month", "year"],
                        "description": "只要这段时间内的结果。查「最近」「今天」「本周」这类时效性强的问题时用。",
                    },
                    "max_results": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 10,
                        "description": "返回几条结果，1 到 10，默认 5。问得很具体时可以少要几条；要得越多每条摘要越短。",
                    },
                    "include_domains": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": (
                            "只在这些域名里搜，如 [\"gov.cn\"]。要官方口径（政策、收费标准、办事流程）时用它，"
                            "不要在 query 里写 site:。"
                        ),
                    },
                    "exclude_domains": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "排除这些域名的结果。",
                    },
                },
                "required": ["query"],
            },
            "strict": None,
        },
    }


def with_tavily_search(tools: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Mount tavily_search in serp_google_search's place.

    The new data never lists both search tools in one sample, so the swap keeps
    exactly one, at the position SERP held. A list without SERP is returned
    unchanged rather than gaining a search tool it never declared.
    """

    return [
        tavily_search_definition()
        if (tool.get("function") or {}).get("name") == "serp_google_search"
        else tool
        for tool in tools
    ]


# The default prompt is assembled from four blocks: the assistant persona, a
# client-tag block, a session-time block, and the card capability spec. Only the
# session-time block is dynamic; everything else is fixed text.
_PROMPT_HEAD = """你是一个个人助手，请按需调用工具并基于工具结果回答，回答简洁、准确、先结论后细节。

[客户端端标签]
端：mobile_app
平台：ios
接口通道：agent_service_ws
Prompt Profile：mobile_app_ios
"""

_PROMPT_TAIL = """[时间相关规则]
当前会话初始时间已在上方提供；如用户问题涉及动态时间且 current_datetime 工具不可用，请明确说明时间依据来自会话初始时间。

[卡片展示能力]
当前客户端可以在对话中间渲染一个展示卡片；地图卡片展开后支持拖动、缩放和选择地点。
当用户想看结构化结果（如比赛比分、天气/数据、清单、选项、提示、表情等）时，可以使用 show_card 工具展示卡片结合口述结论；一次回答最多一个卡片，不需要卡片时就只输出文本。
若无法调用工具，可退而在正常文本之外追加一个用三反引号包裹的 card 代码块（内容为同样的 JSON 对象）。不要在 JSON 里写颜色，只能用 tone 字段（neutral/info/success/warning/danger/brand），客户端会自动适配深色/浅色主题。
支持的 type：
- hint 提示：{"type":"hint","title":"标题","body":"内容","tone":"info"}
- emoji 表情：{"type":"emoji","emoji":"🎉","caption":"说明"}
- animation 动画：{"type":"animation","name":"pulse|wave|spinner|success|thinking","caption":"处理中"}
- score 比分：{"type":"score","title":"英超","status":"第78分钟","home":{"name":"曼城","score":2},"away":{"name":"阿森纳","score":1},"note":"备注"}
- weather 天气：{"type":"weather","city":"北京","condition":"sunny|clear|cloudy|overcast|rain|showers|thunder|snow|fog|wind","temp":26,"unit":"℃","desc":"小雨转多云","high":29,"low":21,"humidity":"72%","wind":"东北风3级"}（查天气优先用它，有动效）
- stat 数据：{"type":"stat","title":"北京空气","items":[{"label":"AQI","value":42}]}
- list 列表：{"type":"list","title":"今日安排","rows":[{"title":"晨会","subtitle":"09:30","trailing":"会议室A"}]}
- choice 选择：{"type":"choice","prompt":"推荐路线","options":[{"label":"地铁","hint":"约35分钟","selected":true}]}
- custom 自定义：{"type":"custom","title":"标题","emoji":"✨","lines":["第一行","第二行"],"tone":"brand"}
- map 地图：{"type":"map","title":"附近的咖啡店","provider":"osm","markers":[{"id":"1","name":"地点名","address":"地址","latitude":39.9,"longitude":116.4,"distanceMeters":320}],"routes":[{"mode":"driving","distanceMeters":1200,"durationSeconds":480,"path":[{"latitude":39.9,"longitude":116.4}]}]}。地图数据必须原样来自 map_search 工具，地点/附近/路线查询必须使用 map 卡片，不能改用 list、choice 或纯文字描述。
示例（展示比分）：
```card
{"type":"score","title":"英超联赛","status":"第78分钟","home":{"name":"曼城","score":2},"away":{"name":"阿森纳","score":1},"note":"哈兰德梅开二度"}
```"""


def session_time_block(now: float | None = None) -> str:
    """Render the default session-time block in UTC+8 / ``CST``.

    The demo host often runs on UTC, and labelling a UTC clock as Beijing time
    (or vice versa) would make every "今天" the model reasons about wrong.

    Args:
        now: Unix timestamp to stamp into the block. Defaults to wall clock.

    Returns:
        The session-time block, newline-terminated.
    """

    stamp = time.time() if now is None else now
    utc = time.gmtime(stamp)
    local = time.gmtime(stamp + _SESSION_TIME_UTC_OFFSET_SEC)
    return (
        "[当前会话时间]\n"
        f"服务端本地时间：{time.strftime('%Y-%m-%d %H:%M:%S', local)} {_SESSION_TIME_ZONE_LABEL}\n"
        f"UTC 时间：{time.strftime('%Y-%m-%dT%H:%M:%SZ', utc)}\n"
        f"Unix 时间戳：{int(stamp)}\n"
    )


def default_system_task_text(now: float | None = None) -> str:
    """Build the default ui_card task body.

    This is only the task half of the system. The assistant shell that precedes
    it is a separate segment; see :func:`ui_card_system_segments`.

    Args:
        now: Unix timestamp to stamp into the prompt. Defaults to wall clock.

    Returns:
        The task body string.
    """

    return (
        f"Hardness controlled prompt:\n{_PROMPT_HEAD}\n"
        f"{session_time_block(now)}\n{_PROMPT_TAIL}\n"
    )


SYSTEM_LAYOUT_SEGMENTED = "segmented"
SYSTEM_LAYOUT_TASK_ONLY = "task_only"


def ui_card_system_segments(
    task_text: str,
    *,
    layout: str = SYSTEM_LAYOUT_SEGMENTED,
    prefix_id: str = DEFAULT_SYSTEM_PREFIX_ID,
) -> List[Dict[str, Any]]:
    """Order the ui_card system segments for the selected layout.

    Which layout and which shell are correct are both properties of the
    preset, not of this page:

    ``segmented`` — the system is two segments: an assistant shell and the
    task text. The shell varies with ``prefix_id``.

    ``task_only`` — the system is a single text segment. No shell is added, and
    ``prefix_id`` is ignored.

    The ``<|im_start|>`` marker and the ordinary ``system\\n`` text are added by
    the runtime in both layouts; writing either one into a segment would
    duplicate it.

    Args:
        task_text: The task body — the whole system under ``task_only``.
        layout: ``segmented`` or ``task_only``.
        prefix_id: A key of :data:`SYSTEM_PREFIXES`, naming the shell the target
            preset expects.

    Returns:
        Ordered v3 ``system.segments``.

    Raises:
        ValueError: If ``layout`` or ``prefix_id`` is not one of the known values.
    """

    if layout == SYSTEM_LAYOUT_TASK_ONLY:
        return [{"kind": "text", "text": task_text}]
    if layout != SYSTEM_LAYOUT_SEGMENTED:
        raise ValueError(
            f"unknown system layout {layout!r}; expected "
            f"{SYSTEM_LAYOUT_SEGMENTED!r} or {SYSTEM_LAYOUT_TASK_ONLY!r}"
        )
    if prefix_id not in SYSTEM_PREFIXES:
        raise ValueError(
            f"unknown system prefix {prefix_id!r}; expected one of "
            f"{sorted(SYSTEM_PREFIXES)}"
        )
    return [
        {"kind": "text", "text": SYSTEM_PREFIXES[prefix_id]},
        {"kind": "text", "text": task_text},
    ]
