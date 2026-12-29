"""Configuration loading for the uicard tools.

Endpoints and API keys live in a JSON file outside the repo history so the demo
can be re-pointed without a code change:

    configs/agent_tools.json          (default location, git-ignored)
    $AGENT_TOOLS_CONFIG               (explicit override path)

The file is re-read whenever its mtime changes, so editing keys does not
require a service restart.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any, Dict


DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[3] / "configs" / "agent_tools.json"

DEFAULTS: Dict[str, Dict[str, Any]] = {
    "serp_google_search": {
        "endpoint": "",
        "api_key": "",
        "timeout_sec": 20.0,
        "retry_budget_sec": 9.0,
        # Optional test hook: delay a successful SERP result before returning
        # it to the model. Production defaults to no added delay.
        "response_delay_sec": 0.0,
    },
    "amap_weather": {
        "endpoint": "https://restapi.amap.com/v3/weather/weatherInfo",
        "api_key": "",
        "timeout_sec": 10.0,
    },
    # Alternative backend for serp_google_search. The tool name and the result
    # shape the model sees stay the same; only the upstream provider changes.
    #
    # `country` is what makes Chinese queries work: without it 「陕西历史博物馆
    # 参观预约」 comes back with the Wikipedia page for 陕西省. With it, plain
    # "basic" depth matches "advanced" on relevance at roughly a tenth of the
    # latency (~0.4s vs ~4.3s median), so basic is the default. Leave `country`
    # empty to auto-pick china for CJK queries.
    #
    # include_answer defaults off: Tavily writes its summary in English even
    # for Chinese queries, and the SERP-shaped answer_box is Chinese, so
    # switching it on puts English prose into the model's prefill.
    "tavily": {
        "endpoint": "https://api.tavily.com/search",
        "api_key": "",
        "search_depth": "basic",
        "max_results": 10,
        "include_answer": False,
        "country": "",
        "timeout_sec": 20.0,
    },
    # The native tavily_search tool, as opposed to the SERP-shaped shim above.
    # Endpoint and key fall back to the `tavily` section, so one Tavily account
    # serves both.
    "tavily_search": {
        "endpoint": "",
        "api_key": "",
        "search_depth": "advanced",
        "chunks_per_source": 1,
        "content_cap": 500,
        "total_cap": 3000,
        "max_results": 5,
        "country": "",
        "timeout_sec": 20.0,
    },
    "map_search": {
        "base_url": "https://restapi.amap.com",
        "api_key": "",
        "timeout_sec": 10.0,
    },
    "get_client_location": {
        # Fixed mock position: 北京市海淀区中关村.
        "latitude": 39.9593,
        "longitude": 116.2979,
        "accuracy": 28,
        "city": "北京市",
    },
    # Browser-side map rendering. These are AMap *JS API* credentials, a
    # different key type from the Web-service key `map_search` uses: the JS key
    # is meant to ship to the browser, the web-service key must not. With this
    # section empty the card falls back to Leaflet with AMap raster tiles.
    "map_display": {
        "amap_js_api_key": "",
        "amap_js_security_code": "",
        "amap_js_service_host": "",
    },
}

_ENV_KEY_FALLBACKS = {
    "serp_google_search": ("SERP_API_KEY", "SERP_HK_API_KEY"),
    "amap_weather": ("AMAP_WEB_API_KEY", "AMAP_API_KEY"),
    "map_search": ("AMAP_WEB_API_KEY", "AMAP_API_KEY"),
    "tavily": ("TAVILY_API_KEY",),
}

_MAP_DISPLAY_ENV = {
    "amap_js_api_key": ("AMAP_JS_API_KEY",),
    "amap_js_security_code": ("AMAP_JS_SECURITY_CODE",),
    "amap_js_service_host": ("AMAP_JS_SERVICE_HOST",),
}

_LOCK = threading.Lock()
_CACHE: Dict[str, Any] = {"path": None, "mtime": None, "data": {}}


def config_path() -> Path:
    """Return the config file path currently in effect."""

    override = os.environ.get("AGENT_TOOLS_CONFIG")
    return Path(override).expanduser() if override else DEFAULT_CONFIG_PATH


def _load_file() -> Dict[str, Any]:
    inline = os.environ.get("AGENT_TOOLS_CONFIG_JSON", "").strip()
    if inline:
        try:
            data = json.loads(inline)
        except ValueError:
            data = {}
        if not isinstance(data, dict):
            data = {}
        with _LOCK:
            _CACHE.update({"path": "ENV:AGENT_TOOLS_CONFIG_JSON", "mtime": None, "data": data})
        return data

    path = config_path()
    try:
        mtime = path.stat().st_mtime
    except OSError:
        with _LOCK:
            _CACHE.update({"path": str(path), "mtime": None, "data": {}})
        return {}
    with _LOCK:
        if _CACHE["path"] == str(path) and _CACHE["mtime"] == mtime:
            return _CACHE["data"]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    with _LOCK:
        _CACHE.update({"path": str(path), "mtime": mtime, "data": data})
    return data


def tool_config(name: str) -> Dict[str, Any]:
    """Merge defaults, the config file, and environment fallbacks for one tool.

    Args:
        name: Tool name, e.g. ``amap_weather``.

    Returns:
        A settings dict; missing keys fall back to :data:`DEFAULTS`.
    """

    merged = dict(DEFAULTS.get(name, {}))
    section = _load_file().get(name)
    if isinstance(section, dict):
        for key, value in section.items():
            if value not in (None, ""):
                merged[key] = value
    if name == "serp_google_search":
        provider_override = os.environ.get("AGENT_SEARCH_PROVIDER", "").strip().lower()
        if provider_override:
            merged["provider"] = provider_override
        delay_override = os.environ.get("SERP_RESPONSE_DELAY_SEC", "").strip()
        if delay_override:
            merged["response_delay_sec"] = delay_override
    if name in {"get_client_location", "amap_weather"}:
        env_prefix = name.upper()
        for field, suffix in (
            ("response_delay_min_ms", "DELAY_MIN_MS"),
            ("response_delay_max_ms", "DELAY_MAX_MS"),
        ):
            override = os.environ.get(f"{env_prefix}_{suffix}", "").strip()
            if override:
                merged[field] = override
    if not str(merged.get("api_key") or "").strip():
        for env_name in _ENV_KEY_FALLBACKS.get(name, ()):
            candidate = os.environ.get(env_name, "").strip()
            if candidate:
                merged["api_key"] = candidate
                break
    if name == "tavily_search":
        shared = tool_config("tavily")
        for key in ("endpoint", "api_key"):
            if not str(merged.get(key) or "").strip():
                merged[key] = shared.get(key, "")
    return merged


def map_display_config() -> Dict[str, str]:
    """Return the AMap JS credentials the map card ships to the browser.

    Only the JS-API key belongs here. The Web-service key under ``map_search``
    is deliberately not exposed: it is billed per request and the browser never
    needs it.

    Returns:
        A dict with the non-empty ``amap_js_*`` settings; empty when the demo
        is not configured for AMap, which makes the card use Leaflet with AMap
        raster tiles.
    """

    section = _load_file().get("map_display")
    merged = dict(DEFAULTS["map_display"])
    if isinstance(section, dict):
        for key, value in section.items():
            if key in merged and value not in (None, ""):
                merged[key] = str(value).strip()
    for key, env_names in _MAP_DISPLAY_ENV.items():
        if merged.get(key):
            continue
        for env_name in env_names:
            candidate = os.environ.get(env_name, "").strip()
            if candidate:
                merged[key] = candidate
                break
    # AMap JS 2.0 rejects requests without either the JS security code or a
    # proxy service host, so a bare key is treated as unconfigured.
    if not merged["amap_js_api_key"]:
        return {}
    if not merged["amap_js_security_code"] and not merged["amap_js_service_host"]:
        return {}
    return {key: value for key, value in merged.items() if value}


def tool_delay_settings() -> Dict[str, Dict[str, Any]]:
    """Return the current local-tool delay ranges without exposing secrets."""

    result: Dict[str, Dict[str, Any]] = {}
    for name in ("get_client_location", "amap_weather"):
        settings = tool_config(name)
        try:
            low = max(0.0, float(settings.get("response_delay_min_ms", 0.0)))
            high = max(low, float(settings.get("response_delay_max_ms", low)))
        except (TypeError, ValueError):
            low = high = 0.0
        result[name] = {
            "enabled": high > 0,
            "min_ms": low,
            "max_ms": high,
        }
    return result

def configuration_status() -> Dict[str, Any]:
    """Report which tools have a usable key, without leaking the key itself."""

    inline = os.environ.get("AGENT_TOOLS_CONFIG_JSON", "").strip()
    path = config_path()
    return {
        "config_path": "ENV:AGENT_TOOLS_CONFIG_JSON" if inline else str(path),
        "config_exists": bool(inline) or path.exists(),
        "configured": {
            name: bool(str(tool_config(name).get("api_key") or "").strip())
            for name in (
                "serp_google_search", "amap_weather", "map_search", "tavily", "tavily_search"
            )
        },
    }
