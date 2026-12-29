"""English tool descriptions for the uicard preset (English mode).

The Chinese tool list comes verbatim out of the uicard preset (with
the search tool selected at startup). For English mode every
``description`` field is replaced by its sentence-by-sentence English
translation; names, parameters, enums and required lists stay untouched.

Translations are keyed by the exact Chinese text: if another preset
words a description differently, that description is left as it is rather
than replaced by a translation of something else.
"""

from __future__ import annotations

import json
from typing import Any

_TRANSLATIONS = {
    # get_client_location
    "按需请求手机当前前台位置。仅用于附近搜索或以当前位置为起点的路线查询。":
        "Request the phone's current foreground location on demand. Use it only for nearby searches or for route queries that start from the current location.",
    # amap_weather
    "通过高德地图 API 按城市名或 adcode 查询实时天气或天气预报。extensions=base 查实时天气，all 查预报。成功结果的 cards 字段里带了已组装好的天气卡片编号；展示时把编号传给 show_card 的 card_id，不要自己拼天气卡片。":
        "Query live weather or the weather forecast through the AMap API by city name or adcode. extensions=base returns live weather; all returns the forecast. The cards field of a successful result holds ready-made weather card IDs; to show one, pass its ID to show_card as card_id, and do not build weather cards yourself.",
    "城市名称或高德 adcode。": "City name or AMap adcode.",
    "base 为实时天气，all 为天气预报。": "base for live weather, all for the weather forecast.",
    # map_search
    "地图地点与路线工具。搜索地点用 search，搜索用户当前位置附近的地点用 nearby，查询两地路线用 route。成功结果的 cards 字段里是已经组装好的卡片编号，展示时把编号传给 show_card 的 card_id，不要自己拼地图卡片，也不要改成普通文字列表卡片。":
        "Map place and route tool. Use search to find places, nearby to find places near the user's current location, and route to get a route between two places. The cards field of a successful result holds the IDs of ready-made cards; to show one, pass its ID to show_card as card_id. Do not build map cards yourself, and do not turn them into plain text list cards.",
    "search、nearby 或 route。": "search, nearby or route.",
    "search/nearby 的地点或类别关键词。": "Place or category keyword for search/nearby.",
    "可选城市名，用于消除地点歧义。": "Optional city name, used to disambiguate places.",
    "nearby 中心纬度，应先调用 get_client_location。": "Center latitude for nearby; call get_client_location first.",
    "nearby 中心经度，应先调用 get_client_location。": "Center longitude for nearby; call get_client_location first.",
    "附近搜索半径（米），默认 5000。": "Nearby search radius in meters, default 5000.",
    "route 起点名称或地址。": "Route origin name or address.",
    "route 终点名称或地址。": "Route destination name or address.",
    "可选起点纬度。": "Optional origin latitude.",
    "可选起点经度。": "Optional origin longitude.",
    "可选终点纬度。": "Optional destination latitude.",
    "可选终点经度。": "Optional destination longitude.",
    "driving、walking、transit 或 cycling。免费 OSRM 仅支持 driving。":
        "driving, walking, transit or cycling. The free OSRM backend only supports driving.",
    "最多返回地点数，默认 5，最大 10。": "Maximum number of places to return, default 5, at most 10.",
    # show_card
    "在对话中间渲染一个卡片，随后用一句话简要口述结论。默认自己写 card 对象（hint/emoji/animation/score/stat/list/choice/custom 这 8 种）。部分工具会在返回值里带现成的卡片编号，展示那些结果时改传 card_id，不要自己另写同类卡片。":
        "Render a card in the middle of the conversation, then briefly state the conclusion in one spoken sentence. By default write the card object yourself (one of the 8 types hint/emoji/animation/score/stat/list/choice/custom). Some tools return ready-made card IDs; to show those results pass card_id instead, and do not write a similar card yourself.",
    "自己拼的卡片对象，默认走这个字段。必须含 type，取值之一：hint/emoji/animation/score/stat/list/choice/custom；其余字段依 type 而定。这 8 种没有工具能生成，也没有编号，不要给它们传 card_id。不要写颜色，只能用 tone 字段（neutral/info/success/warning/danger/brand）。示例（比分）：{\"type\":\"score\",\"title\":\"英超\",\"status\":\"第78分钟\",\"home\":{\"name\":\"曼城\",\"score\":2},\"away\":{\"name\":\"阿森纳\",\"score\":1},\"note\":\"哈兰德梅开二度\"}":
        "A card object you build yourself; this is the default field. It must contain type, one of: hint/emoji/animation/score/stat/list/choice/custom; the other fields depend on type. No tool produces these 8 types and they have no IDs, so do not pass card_id for them. Do not write colors; only use the tone field (neutral/info/success/warning/danger/brand). Example (score): {\"type\":\"score\",\"title\":\"Premier League\",\"status\":\"78th minute\",\"home\":{\"name\":\"Man City\",\"score\":2},\"away\":{\"name\":\"Arsenal\",\"score\":1},\"note\":\"Haaland scores twice\"}",
    "只用于工具返回的卡片编号，形如 w1 或 m1，必须是工具返回过的编号，不要编造。其余 8 种卡片没有编号，不要用这个字段。编号在会话内递增不重复，之前拿到的编号一直可用。":
        "Only for card IDs returned by tools, such as w1 or m1. It must be an ID a tool has returned; do not make one up. The other 8 card types have no IDs, so do not use this field for them. IDs increase within the session and never repeat, and any ID received earlier stays valid.",
    # serp_google_search
    "通过 SERP.HK API 执行 Google 高级搜索。": "Run an advanced Google search through the SERP.HK API.",
    "搜索关键词。": "Search keywords.",
    "返回结果数量。": "Number of results to return.",
    # tavily_search
    "通过 Tavily API 执行联网搜索，返回若干条网页结果（标题、网址、相关段落摘要、相关度分）。不支持 Google 的 site: 等高级语法，要限定站点请用 include_domains。":
        "Run a web search through the Tavily API and return several web results (title, URL, relevant passage summary, relevance score). Google advanced syntax such as site: is not supported; to restrict sites, use include_domains.",
    "搜索关键词。用自然的关键词组合，不要写 site:、OR 这类高级语法。":
        "Search keywords. Use a natural combination of keywords; do not write advanced syntax such as site: or OR.",
    "general 为普通网页搜索（默认）；news 为新闻搜索，查最近发生的事、最新动态时用，返回的每条结果会带 published_date。":
        "general is an ordinary web search (default); news is a news search, used for recent events and the latest developments, and each returned result carries published_date.",
    "只要这段时间内的结果。查「最近」「今天」「本周」这类时效性强的问题时用。":
        "Only return results from this time range. Use it for time-sensitive questions such as \"recently\", \"today\" or \"this week\".",
    "返回几条结果，1 到 10，默认 5。问得很具体时可以少要几条；要得越多每条摘要越短。":
        "How many results to return, 1 to 10, default 5. Ask for fewer when the question is very specific; the more results you ask for, the shorter each summary.",
    "只在这些域名里搜，如 [\"gov.cn\"]。要官方口径（政策、收费标准、办事流程）时用它，不要在 query 里写 site:。":
        "Only search within these domains, e.g. [\"gov.cn\"]. Use it when you need the official version (policies, fee standards, procedures); do not write site: in query.",
    "排除这些域名的结果。": "Exclude results from these domains.",
}


def _translate(node: Any) -> Any:
    if isinstance(node, dict):
        return {
            key: (_TRANSLATIONS.get(value, value) if key == "description" and isinstance(value, str) else _translate(value))
            for key, value in node.items()
        }
    if isinstance(node, list):
        return [_translate(item) for item in node]
    return node


def english_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A copy of ``tools`` with every known Chinese description replaced by its English translation."""

    return _translate(json.loads(json.dumps(tools)))
