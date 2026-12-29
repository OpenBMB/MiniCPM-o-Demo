"""AMap's 68 weather descriptions mapped to the 16 approved card scenes.

Only the scene is grouped; card.desc must always retain the source description.
Source: https://lbs.amap.com/api/webservice/guide/tools/weather-code/
"""

WEATHER_GROUPS = {
    "sunny": ("晴",),
    "cloudy": ("少云", "晴间多云", "多云"),
    "overcast": ("阴", "热", "冷", "未知", "平静"),
    "light-rain": ("毛毛雨/细雨", "小雨"),
    "rain": ("雨", "中雨", "小雨-中雨", "冻雨"),
    "heavy-rain": ("大雨", "暴雨", "大暴雨", "特大暴雨", "极端降雨", "中雨-大雨", "大雨-暴雨", "暴雨-大暴雨", "大暴雨-特大暴雨"),
    "showers": ("阵雨", "强阵雨"),
    "thunder": ("雷阵雨", "强雷阵雨", "雷阵雨并伴有冰雹"),
    "snow": ("雪", "阵雪", "小雪", "中雪", "小雪-中雪"),
    "heavy-snow": ("大雪", "暴雪", "中雪-大雪", "大雪-暴雪"),
    "sleet": ("雨雪天气", "雨夹雪", "阵雨夹雪"),
    "fog": ("雾", "浓雾", "强浓雾", "轻雾", "大雾", "特强浓雾"),
    "haze": ("霾", "中度霾", "重度霾", "严重霾"),
    "wind": ("有风", "微风", "和风", "清风", "强风/劲风", "疾风", "大风", "烈风", "风暴", "狂爆风", "飓风", "热带风暴", "龙卷风"),
    "sand": ("浮尘", "扬沙", "沙尘暴", "强沙尘暴"),
}
WEATHER_CONDITIONS = {name: kind for kind, names in WEATHER_GROUPS.items() for name in names}


def condition_of(description: str) -> str:
    """Use exact AMap matches first; tolerate unlisted/compound descriptions."""
    text = str(description or "").strip()
    if text in WEATHER_CONDITIONS:
        return WEATHER_CONDITIONS[text]
    # Specific phenomena precede generic rain/wind. Unknown input stays neutral.
    for words, kind in (
        (("沙", "尘"), "sand"),
        (("雷", "冰雹"), "thunder"),
        (("雨夹雪", "雨雪", "阵雨夹雪"), "sleet"),
        (("暴雪", "大雪"), "heavy-snow"),
        (("雪",), "snow"),
        (("暴雨", "大雨", "极端降雨"), "heavy-rain"),
        (("阵雨",), "showers"),
        (("小雨", "细雨", "毛毛雨"), "light-rain"),
        (("雨",), "rain"),
        (("霾",), "haze"),
        (("雾",), "fog"),
        (("风",), "wind"),
        (("阴",), "overcast"),
        (("云",), "cloudy"),
        (("晴",), "sunny"),
    ):
        if any(word in text for word in words):
            return kind
    return "overcast"
