"""Italian tool descriptions for the uicard preset (Italian mode).

Same approach as ``english_tools``: every ``description`` field is replaced by
its Italian translation, keyed by the exact Chinese source text; names,
parameters, enums and required lists stay untouched.
"""

from __future__ import annotations

import json
from typing import Any

_TRANSLATIONS = {
    # get_client_location
    "按需请求手机当前前台位置。仅用于附近搜索或以当前位置为起点的路线查询。":
        "Richiedi su richiesta la posizione attuale in primo piano del telefono. Usalo solo per ricerche nelle vicinanze o per percorsi che partono dalla posizione attuale.",
    # amap_weather
    "通过高德地图 API 按城市名或 adcode 查询实时天气或天气预报。extensions=base 查实时天气，all 查预报。成功结果的 cards 字段里带了已组装好的天气卡片编号；展示时把编号传给 show_card 的 card_id，不要自己拼天气卡片。":
        "Interroga il meteo in tempo reale o le previsioni tramite l'API di AMap usando il nome della città o l'adcode. extensions=base restituisce il meteo in tempo reale; all restituisce le previsioni. Il campo cards di un risultato riuscito contiene gli ID delle card meteo già pronte; per mostrarne una, passa l'ID a show_card come card_id e non costruire tu le card meteo.",
    "城市名称或高德 adcode。": "Nome della città o adcode di AMap.",
    "base 为实时天气，all 为天气预报。": "base per il meteo in tempo reale, all per le previsioni.",
    # map_search
    "地图地点与路线工具。搜索地点用 search，搜索用户当前位置附近的地点用 nearby，查询两地路线用 route。成功结果的 cards 字段里是已经组装好的卡片编号，展示时把编号传给 show_card 的 card_id，不要自己拼地图卡片，也不要改成普通文字列表卡片。":
        "Strumento per luoghi e percorsi sulla mappa. Usa search per cercare luoghi, nearby per cercare luoghi vicino alla posizione attuale dell'utente e route per ottenere un percorso tra due luoghi. Il campo cards di un risultato riuscito contiene gli ID delle card già pronte; per mostrarne una, passa l'ID a show_card come card_id. Non costruire tu le card della mappa e non trasformarle in semplici card elenco testuali.",
    "search、nearby 或 route。": "search, nearby o route.",
    "search/nearby 的地点或类别关键词。": "Parola chiave per luogo o categoria per search/nearby.",
    "可选城市名，用于消除地点歧义。": "Nome della città facoltativo, per disambiguare i luoghi.",
    "nearby 中心纬度，应先调用 get_client_location。": "Latitudine del centro per nearby; chiama prima get_client_location.",
    "nearby 中心经度，应先调用 get_client_location。": "Longitudine del centro per nearby; chiama prima get_client_location.",
    "附近搜索半径（米），默认 5000。": "Raggio di ricerca nelle vicinanze in metri, predefinito 5000.",
    "route 起点名称或地址。": "Nome o indirizzo del punto di partenza per route.",
    "route 终点名称或地址。": "Nome o indirizzo del punto di arrivo per route.",
    "可选起点纬度。": "Latitudine facoltativa del punto di partenza.",
    "可选起点经度。": "Longitudine facoltativa del punto di partenza.",
    "可选终点纬度。": "Latitudine facoltativa del punto di arrivo.",
    "可选终点经度。": "Longitudine facoltativa del punto di arrivo.",
    "driving、walking、transit 或 cycling。免费 OSRM 仅支持 driving。":
        "driving, walking, transit o cycling. Il backend OSRM gratuito supporta solo driving.",
    "最多返回地点数，默认 5，最大 10。": "Numero massimo di luoghi restituiti, predefinito 5, massimo 10.",
    # show_card
    "在对话中间渲染一个卡片，随后用一句话简要口述结论。默认自己写 card 对象（hint/emoji/animation/score/stat/list/choice/custom 这 8 种）。部分工具会在返回值里带现成的卡片编号，展示那些结果时改传 card_id，不要自己另写同类卡片。":
        "Mostra una card in mezzo alla conversazione, poi indica brevemente la conclusione in una frase parlata. Per impostazione predefinita scrivi tu l'oggetto card (uno degli 8 tipi hint/emoji/animation/score/stat/list/choice/custom). Alcuni strumenti restituiscono ID di card già pronti; per mostrare quei risultati passa invece card_id e non scrivere tu una card simile.",
    "自己拼的卡片对象，默认走这个字段。必须含 type，取值之一：hint/emoji/animation/score/stat/list/choice/custom；其余字段依 type 而定。这 8 种没有工具能生成，也没有编号，不要给它们传 card_id。不要写颜色，只能用 tone 字段（neutral/info/success/warning/danger/brand）。示例（比分）：{\"type\":\"score\",\"title\":\"英超\",\"status\":\"第78分钟\",\"home\":{\"name\":\"曼城\",\"score\":2},\"away\":{\"name\":\"阿森纳\",\"score\":1},\"note\":\"哈兰德梅开二度\"}":
        "Oggetto card che costruisci tu; è il campo predefinito. Deve contenere type, uno tra: hint/emoji/animation/score/stat/list/choice/custom; gli altri campi dipendono da type. Nessuno strumento produce questi 8 tipi e non hanno ID, quindi non passare card_id per loro. Non scrivere colori; usa solo il campo tone (neutral/info/success/warning/danger/brand). Esempio (score): {\"type\":\"score\",\"title\":\"Premier League\",\"status\":\"78° minuto\",\"home\":{\"name\":\"Man City\",\"score\":2},\"away\":{\"name\":\"Arsenal\",\"score\":1},\"note\":\"Haaland segna due volte\"}",
    "只用于工具返回的卡片编号，形如 w1 或 m1，必须是工具返回过的编号，不要编造。其余 8 种卡片没有编号，不要用这个字段。编号在会话内递增不重复，之前拿到的编号一直可用。":
        "Solo per gli ID delle card restituiti dagli strumenti, come w1 o m1. Deve essere un ID restituito da uno strumento; non inventarlo. Gli altri 8 tipi di card non hanno ID, quindi non usare questo campo per loro. Gli ID crescono durante la sessione e non si ripetono, e qualsiasi ID ricevuto in precedenza resta valido.",
    # serp_google_search
    "通过 SERP.HK API 执行 Google 高级搜索。": "Esegui una ricerca avanzata su Google tramite l'API SERP.HK.",
    "搜索关键词。": "Parole chiave di ricerca.",
    "返回结果数量。": "Numero di risultati da restituire.",
    # tavily_search
    "通过 Tavily API 执行联网搜索，返回若干条网页结果（标题、网址、相关段落摘要、相关度分）。不支持 Google 的 site: 等高级语法，要限定站点请用 include_domains。":
        "Esegui una ricerca web tramite l'API Tavily e restituisci diversi risultati web (titolo, URL, riepilogo del passaggio pertinente, punteggio di pertinenza). La sintassi avanzata di Google come site: non è supportata; per limitare i siti usa include_domains.",
    "搜索关键词。用自然的关键词组合，不要写 site:、OR 这类高级语法。":
        "Parole chiave di ricerca. Usa una combinazione naturale di parole chiave; non scrivere sintassi avanzata come site: o OR.",
    "general 为普通网页搜索（默认）；news 为新闻搜索，查最近发生的事、最新动态时用，返回的每条结果会带 published_date。":
        "general per la ricerca web normale (predefinito); news per la ricerca di notizie, usata per eventi recenti e ultime novità; ogni risultato restituito riporta published_date.",
    "只要这段时间内的结果。查「最近」「今天」「本周」这类时效性强的问题时用。":
        "Restituisci solo i risultati in questo intervallo di tempo. Usalo per domande sensibili al tempo come \"di recente\", \"oggi\" o \"questa settimana\".",
    "返回几条结果，1 到 10，默认 5。问得很具体时可以少要几条；要得越多每条摘要越短。":
        "Quanti risultati restituire, da 1 a 10, predefinito 5. Chiedine meno quando la domanda è molto specifica; più risultati chiedi, più corto sarà ogni riepilogo.",
    "只在这些域名里搜，如 [\"gov.cn\"]。要官方口径（政策、收费标准、办事流程）时用它，不要在 query 里写 site:。":
        "Cerca solo in questi domini, ad esempio [\"gov.cn\"]. Usalo quando ti serve la versione ufficiale (normative, tariffe, procedure); non scrivere site: in query.",
    "排除这些域名的结果。": "Escludi i risultati da questi domini.",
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


def italian_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A copy of ``tools`` with every known Chinese description replaced by its Italian translation."""

    return _translate(json.loads(json.dumps(tools)))
