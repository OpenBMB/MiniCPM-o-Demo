"""Execution of the five agent-demo tools.

Each executor returns the exact string that is handed back to the model as the
tool result. The shapes follow the model tool contract:

* ``get_client_location`` → ``{"status":"ok","message":"","timestamp":…,
  "latitude":…,"longitude":…,"accuracy":…,"city":…}``
* ``amap_weather`` → the AMap response body, verbatim
* ``serp_google_search`` → the SERP.HK response body, verbatim
* ``tavily_search`` → Tavily's own body, noise fields dropped and snippets
  capped
* ``map_search`` → ``{"provider","operation","query","places",…,"card"}``
* ``show_card`` → ``卡片已展示给用户。``

`show_card` additionally returns the card object so the page can render it; the
model never sees that extra field.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import random
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlsplit

import httpx

from uicard.server.tools.city_names import city_adcode

from uicard.server.tools.config import tool_config
from uicard.server.tools.coords import gcj02_to_wgs84, haversine_meters, wgs84_to_gcj02
from uicard.server.tools.serp_google_search import search_serp_hk


SHOW_CARD_RESULT = "卡片已展示给用户。"
SHOW_CARD_RESULT_EN = "The card has been shown to the user."
SHOW_CARD_RESULT_IT = "La card è stata mostrata all'utente."
MAX_ROUTE_PATH_POINTS = 180
SERP_MAX_ATTEMPTS = 4
SERP_RETRY_DELAY_SEC = 0.25
MAX_SERP_RESPONSE_DELAY_SEC = 300.0
MAX_MIN_RESPONSE_MS = 300000.0

_AMAP_ROUTE_PATHS = {
    "driving": "driving",
    "walking": "walking",
    "transit": "transit/integrated",
    "cycling": "bicycling",
}


def _compact(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def _clamp(value: int, low: int, high: int) -> int:
    return max(low, min(high, value))


def _as_float(value: Any) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _as_int(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


class ToolError(Exception):
    """Raised when a tool cannot produce a contract-shaped result."""


async def execute_tool(
    name: str,
    arguments: Dict[str, Any],
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Run one tool call.

    Args:
        name: Tool name from ``response.tool_call.done``.
        arguments: Parsed tool-call arguments.
        options: Per-call switches from the page, e.g.
            ``{"search_provider": "tavily"}``. ``client_location`` carries the
            position the page looked up and ``weather_live`` skips the
            recorded weather.

    Returns:
        ``{"content": str, "card": dict | None, "error": str | None,
        "elapsed_ms": int}``. ``content`` is always safe to send back as the
        tool result, including on failure.
    """

    started = time.monotonic()
    options = options or {}
    card: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    try:
        if name == "get_client_location":
            content = _get_client_location(options.get("client_location"))
        elif name == "amap_weather":
            content = await _amap_weather(arguments, live=bool(options.get("weather_live")))
        elif name == "serp_google_search":
            content = await _serp_google_search(
                arguments,
                options.get("search_provider"),
                options.get("serp_response_delay_sec"),
            )
        elif name == "tavily_search":
            content = await _tavily_search(arguments)
        elif name == "map_search":
            content = await _map_search(arguments)
        elif name == "show_card":
            content, card = _show_card(arguments)
        else:
            raise ToolError(f"unknown tool: {name}")
        if name in {"get_client_location", "amap_weather"}:
            await _sleep_configured_tool_delay(name, options)
        await hold_until_min_response(started, name, options)
    except Exception as exc:  # noqa: BLE001 - surfaced to the model and the UI
        error = f"{type(exc).__name__}: {exc}" if not isinstance(exc, ToolError) else str(exc)
        content = _compact({"status": "error", "message": error})
    return {
        "content": content,
        "card": card,
        "error": error,
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }


# ---------------------------------------------------------------- local tool delay


async def _sleep_configured_tool_delay(
    name: str,
    options: Optional[Dict[str, Any]] = None,
) -> None:
    """Wait for a configured or per-request local-tool delay range."""

    settings = tool_config(name)
    prefix = "get_client_location" if name == "get_client_location" else "amap_weather"
    enabled_key = f"{prefix}_delay_enabled"
    min_key = f"{prefix}_delay_min_ms"
    max_key = f"{prefix}_delay_max_ms"
    if options is not None and enabled_key in options:
        enabled = bool(options.get(enabled_key))
        try:
            low = max(0.0, float(options.get(min_key, 0.0)))
            high = max(low, float(options.get(max_key, low)))
        except (TypeError, ValueError):
            low = high = 0.0
    else:
        try:
            low = max(0.0, float(settings.get("response_delay_min_ms", 0.0)))
            high = max(low, float(settings.get("response_delay_max_ms", low)))
        except (TypeError, ValueError):
            low = high = 0.0
        enabled = high > 0
    if enabled and high > 0:
        await asyncio.sleep(random.uniform(low, high) / 1000.0)


async def hold_until_min_response(started: float, name: str, options: Dict[str, Any]) -> None:
    """Hold a result back until ``options["<name>_min_response_ms"]`` has passed.

    A floor, not an extra delay: a call already slower than it is not held any
    further.
    """

    try:
        floor_ms = float(options.get(f"{name}_min_response_ms"))
    except (TypeError, ValueError):
        return
    if not math.isfinite(floor_ms) or floor_ms <= 0:
        return
    remaining = min(floor_ms, MAX_MIN_RESPONSE_MS) / 1000.0 - (time.monotonic() - started)
    if remaining > 0:
        await asyncio.sleep(remaining)


# ---------------------------------------------------------------- client location


def _get_client_location(client: Any = None) -> str:
    """Return the page's real position, or the fixed mock (北京市海淀区).

    ``client`` is what the page looked up through the AMap JS API: GCJ-02
    coordinates, an accuracy in metres and a city. The client payload holds
    WGS-84, the frame a browser reports, so the coordinates are converted
    back. Anything unusable falls through to the mock.
    """

    real = _client_position(client)
    if real is not None:
        return _compact({"status": "ok", "message": "", "timestamp": int(time.time() * 1000), **real})
    settings = tool_config("get_client_location")
    return _compact(
        {
            "status": "ok",
            "message": "",
            "timestamp": int(time.time() * 1000),
            "latitude": _as_float(settings.get("latitude")) or 39.9593,
            "longitude": _as_float(settings.get("longitude")) or 116.2979,
            "accuracy": _as_int(settings.get("accuracy"), 28),
            "city": _text(settings.get("city")) or "北京市",
        }
    )


def _client_position(client: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(client, dict):
        return None
    latitude = _as_float(client.get("latitude"))
    longitude = _as_float(client.get("longitude"))
    city = _text(client.get("city"))
    if latitude is None or longitude is None or not city:
        return None
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        return None
    if _text(client.get("coord_system")).lower() != "wgs84":
        latitude, longitude = gcj02_to_wgs84(latitude, longitude)
    accuracy = _as_float(client.get("accuracy"))
    return {
        "latitude": latitude,
        "longitude": longitude,
        "accuracy": int(round(accuracy)) if accuracy and accuracy > 0 else 28,
        "city": city,
    }


# ---------------------------------------------------------------------- show_card


def _show_card(arguments: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    card = arguments.get("card")
    if isinstance(card, str):
        try:
            card = json.loads(card)
        except ValueError as exc:
            raise ToolError(f"card is not valid JSON: {exc}") from exc
    if not isinstance(card, dict) or not _text(card.get("type")):
        raise ToolError("show_card requires a card object with a type field")
    return SHOW_CARD_RESULT, card


# ------------------------------------------------------------------ amap_weather


async def _amap_weather(arguments: Dict[str, Any], live: bool = False) -> str:
    """Query AMap, or replay the recorded answers when the config has them.

    ``live`` ignores the recordings, for the page that wants today's weather.
    """

    settings = tool_config("amap_weather")
    # 高德只认中文城市名或 adcode：英文模式下模型写的 Beijing 先换成北京的 adcode。
    arguments = {**arguments, "city": city_adcode(_text(arguments.get("city")))}
    fixed_records = settings.get("fixed_weather_records")
    if not live and isinstance(fixed_records, dict) and fixed_records:
        return _fixed_amap_weather(arguments, fixed_records)
    key = _text(settings.get("api_key"))
    if not key:
        raise ToolError("amap_weather api_key is not configured (configs/agent_tools.json)")
    params = {
        "key": key,
        "city": _text(arguments.get("city")) or "北京",
        "extensions": _text(arguments.get("extensions")) or "base",
    }
    async with httpx.AsyncClient(timeout=float(settings.get("timeout_sec", 10.0))) as client:
        response = await client.get(str(settings.get("endpoint")), params=params)
    return _normalize_amap_weather(response.text)


_FIXED_WEATHER_CITY_ALIASES = {
    "北京": "北京", "北京市": "北京", "110000": "北京",
    "上海": "上海", "上海市": "上海", "310000": "上海",
    "广州": "广州", "广州市": "广州", "440100": "广州",
    "深圳": "深圳", "深圳市": "深圳", "440300": "深圳",
    "西安": "西安", "西安市": "西安", "610100": "西安",
    "成都": "成都", "成都市": "成都", "510100": "成都",
    "杭州": "杭州", "杭州市": "杭州", "330100": "杭州",
}
_FIXED_WEATHER_CITIES = ("北京", "上海", "广州", "深圳", "西安", "成都", "杭州")


def _fixed_weather_city(value: Any, records: Dict[str, Any]) -> str:
    """Resolve a requested city to a stable recorded city."""

    requested = _text(value) or "北京"
    normalized = requested.replace(" ", "").replace("　", "")
    direct = _FIXED_WEATHER_CITY_ALIASES.get(normalized)
    if direct in records:
        return direct
    available = tuple(city for city in _FIXED_WEATHER_CITIES if city in records)
    if not available:
        raise ToolError("fixed_weather_records has no supported cities")
    digest = hashlib.sha256(normalized.encode("utf-8")).digest()
    return available[int.from_bytes(digest[:8], "big") % len(available)]


def _fixed_amap_weather(arguments: Dict[str, Any], records: Dict[str, Any]) -> str:
    """Return a recorded AMap-shaped response without making a network call."""

    city = _fixed_weather_city(arguments.get("city"), records)
    extension = _text(arguments.get("extensions")) or "base"
    if extension not in {"base", "all"}:
        extension = "base"
    record = records.get(city)
    if not isinstance(record, dict) or not isinstance(record.get(extension), dict):
        raise ToolError(f"fixed weather record missing: city={city}, extensions={extension}")
    return _normalize_amap_weather(_compact(record[extension]))


# Field lists kept for the weather tool contract. AMap has since started
# returning extra keys (temperature_float, humidity_float, daytemp_float, …)
# that are not part of the expected payload; projecting the response onto these
# fields keeps the result consistent.
_WEATHER_LIVE_FIELDS = (
    "province",
    "city",
    "adcode",
    "weather",
    "temperature",
    "winddirection",
    "windpower",
    "humidity",
    "reporttime",
)
_WEATHER_FORECAST_FIELDS = ("city", "adcode", "province", "reporttime")
_WEATHER_CAST_FIELDS = (
    "date",
    "week",
    "dayweather",
    "nightweather",
    "daytemp",
    "nighttemp",
    "daywind",
    "nightwind",
    "daypower",
    "nightpower",
)


def _project(source: Dict[str, Any], fields: Tuple[str, ...]) -> Dict[str, Any]:
    return {field: source[field] for field in fields if field in source}


def _normalize_amap_weather(body: str) -> str:
    """Project a successful AMap weather body onto the expected field set.

    Anything unexpected — a non-JSON body, or AMap's own error envelope — is
    passed through untouched so failures stay visible to the model.
    """

    try:
        parsed = json.loads(body)
    except ValueError:
        return body
    if not isinstance(parsed, dict) or str(parsed.get("status")) != "1":
        return body

    result: Dict[str, Any] = _project(parsed, ("status", "count", "info", "infocode"))
    lives = parsed.get("lives")
    forecasts = parsed.get("forecasts")
    if isinstance(lives, list) and lives:
        result["lives"] = [
            _project(live, _WEATHER_LIVE_FIELDS) for live in lives if isinstance(live, dict)
        ]
    elif isinstance(forecasts, list) and forecasts:
        projected = []
        for forecast in forecasts:
            if not isinstance(forecast, dict):
                continue
            entry = _project(forecast, _WEATHER_FORECAST_FIELDS)
            entry["casts"] = [
                _project(cast, _WEATHER_CAST_FIELDS)
                for cast in forecast.get("casts") or []
                if isinstance(cast, dict)
            ]
            projected.append(entry)
        result["forecasts"] = projected
    else:
        return body
    return _compact(result)


# ----------------------------------------------------------- serp_google_search


def _contains_cjk(text: str) -> bool:
    return any("一" <= ch <= "鿿" for ch in text)


async def _serp_google_search(
    arguments: Dict[str, Any],
    provider: Optional[str] = None,
    response_delay_override: Any = None,
) -> str:
    """Run a web search and return it in the SERP.HK envelope.

    The model only ever sees the SERP shape it was trained on; ``provider``
    only decides who actually answers the query.
    """

    query = _text(arguments.get("query"))
    if not query:
        raise ToolError("serp_google_search requires query")
    resolved = _text(provider).lower() or _text(tool_config("serp_google_search").get("provider")).lower()
    if resolved == "tavily":
        content = await _tavily_as_serp(query, arguments)
    else:
        if resolved and resolved not in {"serp", "serp_hk"}:
            raise ToolError(f"unknown search provider: {resolved}")
        content = await _serp_hk_search(query, arguments)
    configured_delay = tool_config("serp_google_search").get("response_delay_sec", 0.0)
    response_delay = _serp_response_delay_seconds(configured_delay)
    if response_delay_override not in (None, ""):
        override = _serp_response_delay_seconds(response_delay_override)
        if override is not None:
            response_delay = override
    if response_delay is None:
        response_delay = 0.0
    if response_delay:
        await asyncio.sleep(response_delay)
    return content


def _serp_response_delay_seconds(value: Any) -> Optional[float]:
    """Parse and bound a SERP response delay, returning None for bad input."""

    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed) or parsed < 0:
        return None
    return min(parsed, MAX_SERP_RESPONSE_DELAY_SEC)


async def _serp_hk_search(query: str, arguments: Dict[str, Any]) -> str:
    settings = tool_config("serp_google_search")
    key = _text(settings.get("api_key"))
    if not key:
        raise ToolError(
            "serp_google_search api_key is not configured (configs/agent_tools.json)"
        )
    timeout = float(settings.get("timeout_sec", 20.0))
    retry_budget = float(settings.get("retry_budget_sec", 9.0))
    endpoint = str(settings.get("endpoint"))

    # The MCP client is synchronous; run it in a worker thread to preserve this
    # executor's async contract. Soft failures remain retryable.
    started = time.monotonic()
    body = ""
    for attempt in range(1, SERP_MAX_ATTEMPTS + 1):
        try:
            body = await asyncio.to_thread(
                search_serp_hk,
                query,
                key,
                5,
                timeout_seconds=timeout,
                url=endpoint,
            )
        except Exception as exc:  # noqa: BLE001 - surfaced to the model
            body = _compact({"code": -1, "msg": f"serp request failed: {exc}", "result": None})
        if attempt == SERP_MAX_ATTEMPTS or not _serp_is_retryable(body):
            break
        delay = SERP_RETRY_DELAY_SEC * attempt
        if time.monotonic() - started + delay >= retry_budget:
            break
        await asyncio.sleep(delay)
    return body


# Modules that count as an actual answer. A body carrying none of them is the
# vendor's soft failure, not a genuine "no results for this query".
_SERP_SUBSTANTIVE_MODULES = (
    "organic",
    "top_stories",
    "answer_box",
    "knowledge_graph",
    "people_also_ask",
)


def _serp_is_retryable(body: str) -> bool:
    try:
        parsed = json.loads(body)
    except ValueError:
        return False
    if not isinstance(parsed, dict):
        return False
    code = parsed.get("code")
    if isinstance(code, int) and (code == 3102 or code >= 500):
        return True
    if code is not None and code != 0:
        return False
    # MCP unwraps result.content[].text. The text may be either the old
    # {code,msg,result} envelope or the result object itself.
    result = parsed.get("result") if code is not None else parsed
    if not isinstance(result, dict):
        return True
    return not any(result.get(module) for module in _SERP_SUBSTANTIVE_MODULES)


# ------------------------------------------------------- tavily as serp shim


async def _tavily_as_serp(query: str, arguments: Dict[str, Any]) -> str:
    """Answer serp_google_search from Tavily, in the SERP.HK envelope.

    Tavily's own schema (``results[].url/title/content``) differs from the SERP
    tool contract, so the response is projected onto the SERP modules —
    ``organic`` entries with ``display_link/link/rank/snippet/title``, plus an
    ``answer_box`` when Tavily returns a synthesized answer. Fields SERP has
    and Tavily does not (``top_stories``, ``people_also_ask``) stay present but
    empty, matching the SERP-shaped result for such queries.
    """

    settings = tool_config("tavily")
    key = _text(settings.get("api_key"))
    if not key:
        raise ToolError("tavily api_key is not configured (configs/agent_tools.json)")
    max_results = _clamp(
        _as_int(arguments.get("num"), _as_int(settings.get("max_results"), 10)), 1, 20
    )
    payload = {
        "query": query,
        "max_results": max_results,
        "search_depth": _text(settings.get("search_depth")) or "basic",
        "include_answer": bool(settings.get("include_answer", False)),
    }
    # Same reasoning as the SERP gl/hl auto-pick: a Chinese query without a
    # region hint drifts to English-language and off-topic sources.
    country = _text(settings.get("country")) or ("china" if _contains_cjk(query) else "")
    if country:
        payload["country"] = country
    async with httpx.AsyncClient(timeout=float(settings.get("timeout_sec", 20.0))) as client:
        response = await client.post(
            str(settings.get("endpoint")),
            json=payload,
            headers={"Authorization": f"Bearer {key}"},
        )
    try:
        parsed = response.json()
    except ValueError as exc:
        raise ToolError(f"tavily returned a non-JSON body: {response.text[:200]}") from exc
    if not isinstance(parsed, dict):
        raise ToolError("tavily returned an unexpected body")
    if response.status_code >= 400:
        detail = parsed.get("detail") or parsed.get("error") or response.text[:200]
        raise ToolError(f"tavily: {detail}")

    organic = []
    for rank, item in enumerate(parsed.get("results") or [], start=1):
        if not isinstance(item, dict):
            continue
        link = _text(item.get("url"))
        if not link:
            continue
        organic.append(
            {
                "display_link": _display_link(link),
                "link": link,
                "rank": rank,
                "snippet": _text(item.get("content")),
                "title": _text(item.get("title")),
            }
        )

    result: Dict[str, Any] = {
        "general": {"engine": "google", "page": 1, "query": query, "type": "search"},
    }
    answer = _text(parsed.get("answer"))
    if answer:
        result["answer_box"] = {"answer": answer, "rank": 1, "type": "text"}
    result["top_stories"] = []
    result["organic"] = organic
    result["people_also_ask"] = []
    result["people_also_search_for"] = []
    return _compact({"code": 0, "msg": "success", "result": result})


def _display_link(url: str) -> str:
    """Rebuild SERP's breadcrumb-style display link from a plain URL.

    SERP renders ``https://host`` for a bare domain and ``https://host › seg``
    once there is a path, and the model has seen both forms.
    """

    parsed = urlsplit(url)
    host = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme else parsed.netloc
    segments = [segment for segment in parsed.path.split("/") if segment][:2]
    if not segments:
        return host
    return " › ".join([host, *segments])


# ----------------------------------------------------------------- tavily_search
#
# The native Tavily tool. Unlike the shim above, the model sees Tavily's own
# result shape, so the request and the trimming must match the expected payload.

TAVILY_TOPICS = ("general", "news")
TAVILY_TIME_RANGES = ("day", "week", "month", "year")
TAVILY_MAX_RESULTS = 10
# Per-result fields kept, in Tavily's own order; published_date only shows up
# for topic=news. Everything else (raw_content, images, answer, ids, timings)
# never appears in the tool result.
TAVILY_KEEP_FIELDS = ("url", "title", "content", "score", "published_date")


async def _tavily_search(arguments: Dict[str, Any]) -> str:
    settings = tool_config("tavily_search")
    key = _text(settings.get("api_key"))
    if not key:
        raise ToolError("tavily api_key is not configured (configs/agent_tools.json)")
    query = _text(arguments.get("query"))
    if not query:
        raise ToolError("tavily_search requires query")
    topic = _text(arguments.get("topic")) or "general"
    if topic not in TAVILY_TOPICS:
        raise ToolError(f"topic must be one of {', '.join(TAVILY_TOPICS)}")
    time_range = _text(arguments.get("time_range"))
    if time_range and time_range not in TAVILY_TIME_RANGES:
        raise ToolError(f"time_range must be one of {', '.join(TAVILY_TIME_RANGES)}")
    max_results = _clamp(
        _as_int(arguments.get("max_results"), _as_int(settings.get("max_results"), 5)),
        1,
        TAVILY_MAX_RESULTS,
    )
    search_depth = _text(settings.get("search_depth")) or "advanced"

    payload: Dict[str, Any] = {
        "query": query,
        "topic": topic,
        "max_results": max_results,
        "search_depth": search_depth,
        "include_answer": False,
        "include_raw_content": False,
    }
    if search_depth == "advanced":
        payload["chunks_per_source"] = _clamp(_as_int(settings.get("chunks_per_source"), 1), 1, 3)
    if time_range:
        payload["time_range"] = time_range
    for field in ("include_domains", "exclude_domains"):
        domains = arguments.get(field)
        if isinstance(domains, list) and domains:
            payload[field] = [str(item) for item in domains]
    country = _text(settings.get("country")) or ("china" if _contains_cjk(query) else "")
    if country:
        payload["country"] = country

    async with httpx.AsyncClient(timeout=float(settings.get("timeout_sec", 20.0))) as client:
        response = await client.post(
            str(settings.get("endpoint")),
            json=payload,
            headers={"Authorization": f"Bearer {key}"},
        )
    try:
        parsed = response.json()
    except ValueError as exc:
        raise ToolError(f"tavily returned a non-JSON body: {response.text[:200]}") from exc
    if response.status_code >= 400 and isinstance(parsed, dict):
        detail = parsed.get("detail") or parsed.get("error") or response.text[:200]
        raise ToolError(f"tavily: {detail}")
    return shape_tavily_response(
        parsed,
        content_cap=_as_int(settings.get("content_cap"), 0),
        total_cap=_as_int(settings.get("total_cap"), 0),
    )


def shape_tavily_response(parsed: Any, *, content_cap: int = 0, total_cap: int = 0) -> str:
    """Drop Tavily's noise fields and apply the two length caps.

    ``content_cap`` bounds one snippet; ``total_cap`` bounds all snippets
    together and is shared out over the results still to come, so a short
    snippet early on leaves its unused share to the ones after it. 0 turns a
    cap off.
    """

    if not isinstance(parsed, dict) or not isinstance(parsed.get("results"), list):
        detail = parsed.get("detail") or parsed.get("error") if isinstance(parsed, dict) else None
        raise ToolError(f"tavily returned an unexpected body: {_compact(detail or parsed)[:200]}")
    results = [
        item for item in parsed["results"] if isinstance(item, dict) and _text(item.get("url"))
    ]
    remaining = total_cap
    shaped: List[Dict[str, Any]] = []
    for index, item in enumerate(results):
        entry = {key: item[key] for key in TAVILY_KEEP_FIELDS if item.get(key) is not None}
        text = _text(entry.get("content"))
        cap = content_cap or len(text)
        if total_cap:
            cap = min(cap, remaining // max(len(results) - index, 1))
            remaining -= min(len(text), cap)
        if cap < len(text):
            entry["content"] = text[:cap]
        shaped.append(entry)
    return _compact({"query": _text(parsed.get("query")), "results": shaped})


# -------------------------------------------------------------------- map_search


async def _map_search(arguments: Dict[str, Any]) -> str:
    settings = tool_config("map_search")
    key = _text(settings.get("api_key"))
    if not key:
        raise ToolError("map_search api_key is not configured (configs/agent_tools.json)")
    base_url = str(settings.get("base_url") or "https://restapi.amap.com").rstrip("/")
    timeout = float(settings.get("timeout_sec", 10.0))
    operation = _text(arguments.get("operation")).lower()
    if operation not in {"search", "nearby", "route"}:
        raise ToolError("operation must be search, nearby, or route")

    async with httpx.AsyncClient(timeout=timeout) as client:
        if operation == "route":
            result = await _map_route(client, base_url, key, arguments)
        else:
            result = await _map_places(client, base_url, key, operation, arguments)
    return _compact(result)


async def _map_places(
    client: httpx.AsyncClient,
    base_url: str,
    key: str,
    operation: str,
    arguments: Dict[str, Any],
) -> Dict[str, Any]:
    query = _text(arguments.get("query"))
    if not query:
        raise ToolError("query is required for search/nearby")
    limit = _clamp(_as_int(arguments.get("limit"), 5), 1, 10)
    params: Dict[str, Any] = {
        "key": key,
        "keywords": query,
        "offset": limit,
        "extensions": "base",
    }
    latitude = _as_float(arguments.get("latitude"))
    longitude = _as_float(arguments.get("longitude"))
    has_center = latitude is not None and longitude is not None

    if operation == "nearby":
        if not has_center:
            raise ToolError("latitude and longitude are required for nearby search")
        gcj_lat, gcj_lon = wgs84_to_gcj02(latitude, longitude)
        params["location"] = f"{gcj_lon:.6f},{gcj_lat:.6f}"
        params["radius"] = _clamp(_as_int(arguments.get("radius"), 5000), 100, 50000)
        params["sortrule"] = "distance"
        endpoint = f"{base_url}/v3/place/around"
    else:
        city = _text(arguments.get("city"))
        if city:
            params["city"] = city
        endpoint = f"{base_url}/v3/place/text"

    body = _amap_json(await client.get(endpoint, params=params))
    places: List[Dict[str, Any]] = []
    for poi in body.get("pois") or []:
        point = _parse_lon_lat(poi.get("location"))
        if point is None:
            continue
        wgs_lat, wgs_lon = gcj02_to_wgs84(point[0], point[1])
        place: Dict[str, Any] = {
            "id": str(poi.get("id") or ""),
            "name": str(poi.get("name") or ""),
            "latitude": wgs_lat,
            "longitude": wgs_lon,
        }
        address = poi.get("address")
        if isinstance(address, str) and address.strip():
            place["address"] = address
        if has_center:
            place["distanceMeters"] = round(
                haversine_meters(latitude, longitude, wgs_lat, wgs_lon)
            )
        places.append(place)
        if len(places) >= limit:
            break
    if not places:
        raise ToolError(f"no places found for {query!r}")

    title = f"附近的{query}" if operation == "nearby" else query
    return {
        "provider": "amap",
        "operation": operation,
        "query": query,
        "places": places,
        "card": {
            "type": "map",
            "title": title,
            "provider": "amap",
            "markers": places,
        },
    }


async def _map_route(
    client: httpx.AsyncClient,
    base_url: str,
    key: str,
    arguments: Dict[str, Any],
) -> Dict[str, Any]:
    mode = _text(arguments.get("mode")).lower() or "driving"
    amap_path = _AMAP_ROUTE_PATHS.get(mode)
    if amap_path is None:
        raise ToolError(f"unsupported route mode: {mode}")
    city = _text(arguments.get("city"))
    origin, origin_gcj = await _resolve_endpoint(client, base_url, key, arguments, "origin", city)
    destination, destination_gcj = await _resolve_endpoint(
        client, base_url, key, arguments, "destination", city
    )
    params: Dict[str, Any] = {
        "key": key,
        "origin": f"{origin_gcj[1]:.6f},{origin_gcj[0]:.6f}",
        "destination": f"{destination_gcj[1]:.6f},{destination_gcj[0]:.6f}",
        "output": "json",
    }
    if mode == "transit":
        if not city:
            raise ToolError("city is required for transit routes")
        params["city"] = city
    body = _amap_json(await client.get(f"{base_url}/v3/direction/{amap_path}", params=params))
    routes = _parse_amap_routes(body, mode)
    if not routes:
        raise ToolError("AMap returned no route")

    markers = [origin, destination]
    return {
        "provider": "amap",
        "operation": "route",
        "origin": origin,
        "destination": destination,
        "routes": routes,
        "card": {
            "type": "map",
            "title": f"{origin['name']} → {destination['name']}",
            "provider": "amap",
            "markers": markers,
            "routes": routes,
        },
    }


async def _resolve_endpoint(
    client: httpx.AsyncClient,
    base_url: str,
    key: str,
    arguments: Dict[str, Any],
    prefix: str,
    city: str,
) -> Tuple[Dict[str, Any], Tuple[float, float]]:
    latitude = _as_float(arguments.get(f"{prefix}_latitude"))
    longitude = _as_float(arguments.get(f"{prefix}_longitude"))
    name = _text(arguments.get(prefix))
    if latitude is not None and longitude is not None:
        place = {
            "id": prefix,
            "name": name or ("起点" if prefix == "origin" else "终点"),
            "latitude": latitude,
            "longitude": longitude,
        }
        return place, wgs84_to_gcj02(latitude, longitude)
    if not name:
        raise ToolError(f"{prefix} name or coordinates are required")
    params: Dict[str, Any] = {"key": key, "address": name}
    if city:
        params["city"] = city
    body = _amap_json(await client.get(f"{base_url}/v3/geocode/geo", params=params))
    for geocode in body.get("geocodes") or []:
        point = _parse_lon_lat(geocode.get("location"))
        if point is None:
            continue
        wgs_lat, wgs_lon = gcj02_to_wgs84(point[0], point[1])
        place = {
            "id": prefix,
            "name": name,
            "latitude": wgs_lat,
            "longitude": wgs_lon,
        }
        formatted = geocode.get("formatted_address")
        if isinstance(formatted, str) and formatted.strip():
            place["address"] = formatted
        return place, point
    raise ToolError(f"place not found: {name}")


def _parse_amap_routes(body: Dict[str, Any], mode: str) -> List[Dict[str, Any]]:
    route = body.get("route")
    if not isinstance(route, dict):
        return []
    routes: List[Dict[str, Any]] = []
    for item in (route.get("paths") or route.get("transits") or [])[:3]:
        if not isinstance(item, dict):
            continue
        entry: Dict[str, Any] = {
            "mode": mode,
            "distanceMeters": _as_int(item.get("distance"), 0),
            "durationSeconds": _as_int(item.get("duration"), 0),
        }
        path = _collect_polyline(item)
        if path:
            entry["path"] = _simplify_path(path, MAX_ROUTE_PATH_POINTS)
        routes.append(entry)
    return routes


def _collect_polyline(path_item: Dict[str, Any]) -> List[Dict[str, float]]:
    points: List[Dict[str, float]] = []
    for step in path_item.get("steps") or []:
        if not isinstance(step, dict):
            continue
        for chunk in str(step.get("polyline") or "").split(";"):
            point = _parse_lon_lat(chunk)
            if point is None:
                continue
            wgs_lat, wgs_lon = gcj02_to_wgs84(point[0], point[1])
            points.append({"latitude": wgs_lat, "longitude": wgs_lon})
    return points


def _simplify_path(path: List[Dict[str, float]], limit: int) -> List[Dict[str, float]]:
    if len(path) <= limit:
        return path
    step = len(path) / float(limit - 1)
    sampled = [path[min(len(path) - 1, int(index * step))] for index in range(limit - 1)]
    sampled.append(path[-1])
    return sampled


def _amap_json(response: httpx.Response) -> Dict[str, Any]:
    try:
        body = response.json()
    except ValueError as exc:
        raise ToolError(f"AMap returned a non-JSON body: {response.text[:200]}") from exc
    if not isinstance(body, dict):
        raise ToolError("AMap returned an unexpected body")
    if str(body.get("status")) != "1":
        raise ToolError(f"AMap: {body.get('info') or 'request failed'}")
    return body


def _parse_lon_lat(value: Any) -> Optional[Tuple[float, float]]:
    """Parse AMap's ``"lon,lat"`` string into ``(latitude, longitude)``."""

    if not isinstance(value, str) or "," not in value:
        return None
    lon_text, _, lat_text = value.strip().partition(",")
    longitude = _as_float(lon_text)
    latitude = _as_float(lat_text)
    if latitude is None or longitude is None:
        return None
    return latitude, longitude
