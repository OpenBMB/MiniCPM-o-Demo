"""Payload v2 for the weather and map tools: pre-assembled cards, ids only.

In v1 the model reads the full tool payload and then has to *re-emit* the whole
card object into `show_card`. That echo is decode work — emitted one token at a
time against a per-Unit non-spoken budget of 45 (listening) / 25 (speaking) —
so a 276-token map card spans 6-11 Units during which the model cannot speak.

v2 assembles the cards server-side and tells the model only their ids. The
guiding rule is *optimise decode, not prefill*:

* Weather keeps its payload byte-for-byte and only gains a ``cards`` field.
  The extra ids cost prefill (cheap, parallel) and save the 37-token echo.
* Map drops the ``card`` block that duplicated ``places`` verbatim, and drops
  the route polyline the model can only copy. Place ``id`` and coordinates stay
  — coordinate-based direction and proximity questions still need them.

`execute_tool_v2` returns the payload for the model in ``content`` and the full
cards for the page in ``cards``; the two are deliberately different views.

"""

from __future__ import annotations

import json
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from uicard.server.tools import executor as v1
from uicard.server.tools.weather import condition_of  # re-export for existing callers
from uicard.server.tools.definitions import (  # noqa: PLC2701 - shared prompt blocks
    UI_CARD_UNIT_POLICY,
    _PROMPT_HEAD,
)
from uicard.server.tools.definitions import (
    session_time_block,
    tool_definitions,
    ui_card_system_segments,
)


WEATHER_CARD_PREFIX = "w"
MAP_CARD_PREFIX = "m"

_FORECAST_LABELS = ("今天", "明天", "后天")
_FORECAST_LABELS_IT = ("Oggi", "Domani", "Dopodomani")


def _wind(direction: Any, power: Any) -> str:
    """Format wind the way the preset cards do, e.g. ``南风≤3级``."""

    direction = str(direction or "").strip()
    power = str(power or "").strip()
    if not direction and not power:
        return ""
    if direction and not direction.endswith("风"):
        direction += "风"
    return f"{direction}{power}级" if power else direction


def _as_int(value: Any) -> Optional[int]:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


# --------------------------------------------------------------- weather cards


def build_weather_cards(
    body: Dict[str, Any],
    start_index: int = 1,
    lang: str = "zh",
) -> List[Dict[str, Any]]:
    """Assemble one card per day from an AMap weather body.

    Args:
        body: Parsed AMap response (``lives`` for base, ``forecasts`` for all).
        start_index: First card number to hand out. The page passes the next
            free number for this session so ids from earlier calls stay valid.
        lang: UI language; Italian localises the day labels, other languages
            keep the original Chinese labels.

    Returns:
        ``[{"card_id": "w1", "label": "今天", "card": {...}}, ...]``. The card
        fields follow the preset format exactly: live cards carry ``humidity``,
        forecast cards carry ``high``/``low`` instead.
    """

    italian = lang == "it"
    live_label = "Oggi" if italian else "今天"
    forecast_labels = _FORECAST_LABELS_IT if italian else _FORECAST_LABELS

    lives = body.get("lives")
    if isinstance(lives, list) and lives and isinstance(lives[0], dict):
        live = lives[0]
        card: Dict[str, Any] = {
            "type": "weather",
            "city": live.get("city"),
            "condition": condition_of(live.get("weather")),
            "unit": "℃",
            "desc": live.get("weather"),
            "dateLabel": live_label,
        }
        # AMap reporttime is local China time. Use a simple 19:00–06:00
        # night theme for clear weather; retain the original weather name.
        try:
            hour = datetime.fromisoformat(str(live.get("reporttime") or "")).hour
            if card["condition"] == "sunny" and (hour >= 19 or hour < 6):
                card["condition"] = "clear"
        except ValueError:
            pass
        direction = str(live.get("winddirection") or "").strip()
        power = str(live.get("windpower") or "").strip()
        if direction:
            card["windDirection"] = direction if direction.endswith("风") else f"{direction}风"
        if power:
            card["windPower"] = f"{power}级"
        temp = _as_int(live.get("temperature"))
        if temp is not None:
            card["temp"] = temp
        humidity = str(live.get("humidity") or "").strip()
        if humidity:
            card["humidity"] = f"{humidity}%"
        wind = _wind(live.get("winddirection"), live.get("windpower"))
        if wind:
            card["wind"] = wind
        return [{"card_id": f"{WEATHER_CARD_PREFIX}{start_index}", "label": live_label, "card": card}]

    forecasts = body.get("forecasts")
    if not (isinstance(forecasts, list) and forecasts and isinstance(forecasts[0], dict)):
        return []
    forecast = forecasts[0]
    city = forecast.get("city")
    cards: List[Dict[str, Any]] = []
    for index, cast in enumerate(forecast.get("casts") or []):
        if not isinstance(cast, dict):
            continue
        card = {
            "type": "weather",
            "city": city,
            "condition": condition_of(cast.get("dayweather")),
            "unit": "℃",
            "desc": cast.get("dayweather"),
        }
        # AMap exposes daytime/nighttime values rather than a separate extrema
        # feed. Preserve both values, but never assume nighttime is the colder one.
        day_temp = _as_int(cast.get("daytemp"))
        night_temp = _as_int(cast.get("nighttemp"))
        high, low = day_temp, night_temp
        if day_temp is not None and night_temp is not None:
            high, low = max(day_temp, night_temp), min(day_temp, night_temp)
        if high is not None:
            card["temp"] = high
            card["high"] = high
        if low is not None:
            card["low"] = low
        wind = _wind(cast.get("daywind"), cast.get("daypower"))
        if wind:
            card["wind"] = wind
        label = forecast_labels[index] if index < len(forecast_labels) else str(cast.get("date") or "")
        card["date"] = cast.get("date")
        card["dateLabel"] = str(cast.get("date") or label)
        direction = str(cast.get("daywind") or "").strip()
        power = str(cast.get("daypower") or "").strip()
        if direction:
            card["windDirection"] = direction if direction.endswith("风") else f"{direction}风"
        if power:
            card["windPower"] = f"{power}级"
        cards.append(
            {
                "card_id": f"{WEATHER_CARD_PREFIX}{start_index + len(cards)}",
                "label": label,
                "card": card,
            }
        )
    return cards


async def weather_v2(
    arguments: Dict[str, Any],
    start_index: int = 1,
    live: bool = False,
    lang: str = "zh",
) -> Tuple[str, List[Dict[str, Any]]]:
    """Run amap_weather and append card ids without touching the payload."""

    raw = await v1._amap_weather(arguments, live=live)  # noqa: SLF001 - same package
    try:
        body = json.loads(raw)
    except ValueError:
        return raw, []
    if not isinstance(body, dict) or str(body.get("status")) != "1":
        return raw, []
    cards = build_weather_cards(body, start_index, lang=lang)
    if not cards:
        return raw, []
    # Payload stays byte-identical apart from the appended ids.
    payload = dict(body)
    payload["cards"] = [{"card_id": c["card_id"], "label": c["label"]} for c in cards]
    return v1._compact(payload), [{"card_id": c["card_id"], "card": c["card"]} for c in cards]  # noqa: SLF001


# ------------------------------------------------------------------- map cards


async def map_search_v2(
    arguments: Dict[str, Any],
    start_index: int = 1,
) -> Tuple[str, List[Dict[str, Any]]]:
    """Run map_search, keep one copy of the data, and hand back a card id."""

    raw = await v1._map_search(arguments)  # noqa: SLF001 - same package
    body = json.loads(raw)
    card = body.get("card")
    if not isinstance(card, dict):
        return raw, []

    payload: Dict[str, Any] = {"provider": body.get("provider"), "operation": body.get("operation")}
    if body.get("query"):
        payload["query"] = body["query"]

    entry: Dict[str, Any] = {
        "card_id": f"{MAP_CARD_PREFIX}{start_index}",
        "title": card.get("title"),
    }
    markers = card.get("markers")
    if isinstance(markers, list):
        entry["markerCount"] = len(markers)
    payload["cards"] = [entry]

    if body.get("operation") == "route":
        payload["origin"] = body.get("origin")
        payload["destination"] = body.get("destination")
        # The polyline is the single largest field in the v1 payload (a 669 m
        # walk costs ~1700 tokens) and the model can only echo it. The page
        # still draws it, from the card below.
        payload["routes"] = [
            {key: route[key] for key in ("mode", "distanceMeters", "durationSeconds") if key in route}
            for route in body.get("routes") or []
            if isinstance(route, dict)
        ]
    else:
        # `places` and `card.markers` were byte-identical in v1; keep one.
        payload["places"] = body.get("places") or []

    return v1._compact(payload), [{"card_id": entry["card_id"], "card": card}]  # noqa: SLF001


# -------------------------------------------------------------------- show_card


def show_card_v2(arguments: Dict[str, Any]) -> Dict[str, Any]:
    """Accept either a card id from a tool or a card the model composed itself.

    The id cannot be resolved here — the registry lives in the page — so a
    ``card_id`` is echoed back for the page to look up.
    """

    card_id = arguments.get("card_id")
    if isinstance(card_id, str) and card_id.strip():
        return {"content": v1.SHOW_CARD_RESULT, "card_id": card_id.strip(), "card": None}
    content, card = v1._show_card(arguments)  # noqa: SLF001 - same package
    return {"content": content, "card_id": None, "card": card}


# ------------------------------------------------------------------- entrypoint


def _card_index_base(options: Dict[str, Any]) -> int:
    """Read the first card number to use, defaulting to 1."""

    try:
        value = int(options.get("card_index_base", 1))
    except (TypeError, ValueError):
        return 1
    return value if value >= 1 else 1


async def execute_tool_v2(
    name: str,
    arguments: Dict[str, Any],
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Run one v2 tool call.

    Returns:
        ``{"content", "cards", "card", "card_id", "error", "elapsed_ms"}``.
        ``content`` goes to the model; ``cards`` goes to the page and never
        reaches the model.

    Card numbering is caller-driven: ``options["card_index_base"]`` is the first
    number to use for this call. The page owns the counter so ids stay unique
    for the whole session and an earlier card can still be shown by its id —
    numbering from 1 on every call would make each new lookup overwrite the
    previous one. The server stays stateless.
    """

    started = time.monotonic()
    options = options or {}
    lang = str(options.get("lang") or "zh")
    start_index = _card_index_base(options)
    cards: List[Dict[str, Any]] = []
    card: Optional[Dict[str, Any]] = None
    card_id: Optional[str] = None
    error: Optional[str] = None
    try:
        if name == "amap_weather":
            content, cards = await weather_v2(
                arguments, start_index, bool(options.get("weather_live")), lang=lang,
            )
            await v1._sleep_configured_tool_delay("amap_weather", options)
        elif name == "map_search":
            content, cards = await map_search_v2(arguments, start_index)
        elif name == "show_card":
            resolved = show_card_v2(arguments)
            content, card, card_id = resolved["content"], resolved["card"], resolved["card_id"]
            # 英文/意大利语页面的会话用对应语言回执，和系统提示、工具说明一致。
            if lang == "en":
                content = v1.SHOW_CARD_RESULT_EN
            elif lang == "it":
                content = v1.SHOW_CARD_RESULT_IT
        else:
            # get_client_location and serp_google_search are unchanged in v2.
            result = await v1.execute_tool(name, arguments, options)
            return {**result, "cards": [], "card_id": None}
        await v1.hold_until_min_response(started, name, options)
    except Exception as exc:  # noqa: BLE001 - surfaced to the model and the UI
        error = str(exc) if isinstance(exc, v1.ToolError) else f"{type(exc).__name__}: {exc}"
        content = v1._compact({"status": "error", "message": error})  # noqa: SLF001
    return {
        "content": content,
        "cards": cards,
        "card": card,
        "card_id": card_id,
        "error": error,
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }


# ------------------------------------------------------ definitions and prompt


def tool_definitions_v2() -> List[Dict[str, Any]]:
    """The five tools with show_card taught about card ids.

    Only show_card's schema changes; the other four keep their preset
    definitions byte-for-byte, since their *arguments* are unchanged.
    """

    tools = [json.loads(json.dumps(tool)) for tool in tool_definitions()]
    for tool in tools:
        function = tool["function"]
        if function["name"] != "show_card":
            continue
        # The description leads with the self-composed card, not the id. Putting
        # card_id first made the model reach for an id on list/choice/custom
        # cards too — those have no tool behind them and no id to reach for.
        function["description"] = (
            "在对话中间渲染一个卡片，随后用一句话简要口述结论。"
            "默认自己写 card 对象（hint/emoji/animation/score/stat/list/choice/custom 这 8 种）。"
            "只有两个例外：amap_weather 和 map_search 的返回值里带了现成的卡片编号，"
            "展示这两类结果时改传 card_id，不要自己拼天气或地图卡片。"
        )
        function["parameters"] = {
            "type": "object",
            "properties": {
                "card": {
                    "type": "object",
                    "description": (
                        "自己拼的卡片对象，默认走这个字段。必须含 type，取值之一："
                        "hint/emoji/animation/score/stat/list/choice/custom；"
                        "其余字段依 type 而定。这 8 种没有工具能生成，也没有编号，"
                        "不要给它们传 card_id。不要写颜色，只能用 tone 字段"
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
                            ],
                        }
                    },
                    "required": ["type"],
                },
                "card_id": {
                    "type": "string",
                    "description": (
                        "只用于 amap_weather 和 map_search 返回的卡片编号，形如 w1 或 m1，"
                        "必须是工具返回过的编号，不要编造。其余 8 种卡片没有编号，不要用这个字段。"
                        "编号在会话内递增不重复，之前拿到的编号一直可用。"
                    ),
                },
            },
            "required": [],
        }
        function["strict"] = None
    return tools


_PROMPT_TAIL_V2 = """[时间相关规则]
当前会话初始时间已在上方提供；如用户问题涉及动态时间且 current_datetime 工具不可用，请明确说明时间依据来自会话初始时间。

[卡片展示能力]
当前客户端可以在对话中间渲染一个展示卡片；地图卡片展开后支持拖动、缩放和选择地点。
当用户想看结构化结果（如比赛比分、天气/数据、清单、选项、提示、表情等）时，优先调用 show_card 工具展示卡片，再用一句话简要口述结论；一次回答最多一个卡片，不需要卡片时就只输出文本。
默认情况下卡片内容由你自己写，调用 show_card 传 card 对象。不要在 JSON 里写颜色，只能用 tone 字段（neutral/info/success/warning/danger/brand），客户端会自动适配深色/浅色主题。
支持的 type：
- hint 提示：{"type":"hint","title":"标题","body":"内容","tone":"info"}
- emoji 表情：{"type":"emoji","emoji":"🎉","caption":"说明"}
- animation 动画：{"type":"animation","name":"pulse|wave|spinner|success|thinking","caption":"处理中"}
- score 比分：{"type":"score","title":"英超","status":"第78分钟","home":{"name":"曼城","score":2},"away":{"name":"阿森纳","score":1},"note":"备注"}
- stat 数据：{"type":"stat","title":"北京空气","items":[{"label":"AQI","value":42}]}
- list 列表：{"type":"list","title":"今日安排","rows":[{"title":"晨会","subtitle":"09:30","trailing":"会议室A"}]}
- choice 选择：{"type":"choice","prompt":"推荐路线","options":[{"label":"地铁","hint":"约35分钟","selected":true}]}
- custom 自定义：{"type":"custom","title":"标题","emoji":"✨","lines":["第一行","第二行"],"tone":"brand"}
以上 8 种都没有对应的工具，也没有编号，一律自己写 card 对象，不要传 card_id。
示例（展示清单）：{"card":{"type":"list","title":"今日安排","rows":[{"title":"晨会","subtitle":"09:30"}]}}

只有天气和地图这两类结果例外：amap_weather 和 map_search 的返回值里带了 cards 字段，里面是工具已经组装好的卡片编号。展示这两类结果时调用 show_card 传 card_id，不要自己拼天气或地图卡片，也不要编造编号。天气预报会按天给出多个编号，挑你要说的那一天。编号在整个会话里递增且不重复（第二次查地图给的是 m2，不是 m1），之前拿到的编号一直有效；用户想回看前面查过的结果时，直接用当时那个编号，不要为了拿卡片重新查一次。
示例（展示地图结果）：先调用 map_search，拿到 {"cards":[{"card_id":"m1","title":"附近的咖啡店"}],...}，再调用 show_card：{"card_id":"m1"}"""


def default_system_task_text_v2(now: float | None = None) -> str:
    """Build the ui_card task body with the controlled v2 card-id variant.

    Only the task half; the assistant shell is a separate segment assembled by
    :func:`ui_card_system_segments`.
    """

    return (
        f"Hardness controlled prompt:\n{_PROMPT_HEAD}\n"
        f"{session_time_block(now)}\n{_PROMPT_TAIL_V2}\n"
    )
