"""English / pinyin names of major Chinese cities → the AMap adcode of that city.

AMap's weather API only matches Chinese names or adcodes: ``Beijing`` returns an
empty result while ``北京`` works. In English mode the model naturally writes
English city names, so they are mapped here before the query. The target is the
city's adcode rather than its Chinese name, because a bare Chinese name is often
ambiguous (``西安`` returns 黑龙江西安区 first, ``中山`` a district in Taiwan).
Names not in the table (including foreign cities, which AMap has no weather for
anyway) pass through unchanged.

Matching ignores case, spaces, hyphens, apostrophes and a trailing "city" / "shi",
so ``Xi'an``, ``xian``, ``Hong Kong`` and ``Beijing City`` all match.
"""

from __future__ import annotations

import re

_CITIES = {
    # 直辖市、特别行政区
    "北京": ("110000", ["beijing", "peking"]),
    "上海": ("310000", ["shanghai"]),
    "天津": ("120000", ["tianjin", "tientsin"]),
    "重庆": ("500000", ["chongqing", "chungking"]),
    "香港": ("810000", ["hongkong", "hk"]),
    "澳门": ("820000", ["macau", "macao", "aomen"]),
    # 省会、首府
    "石家庄": ("130100", ["shijiazhuang"]),
    "太原": ("140100", ["taiyuan"]),
    "呼和浩特": ("150100", ["hohhot", "huhehaote"]),
    "沈阳": ("210100", ["shenyang"]),
    "长春": ("220100", ["changchun"]),
    "哈尔滨": ("230100", ["harbin", "haerbin"]),
    "南京": ("320100", ["nanjing", "nanking"]),
    "杭州": ("330100", ["hangzhou"]),
    "合肥": ("340100", ["hefei"]),
    "福州": ("350100", ["fuzhou"]),
    "南昌": ("360100", ["nanchang"]),
    "济南": ("370100", ["jinan"]),
    "郑州": ("410100", ["zhengzhou"]),
    "武汉": ("420100", ["wuhan"]),
    "长沙": ("430100", ["changsha"]),
    "广州": ("440100", ["guangzhou", "canton"]),
    "南宁": ("450100", ["nanning"]),
    "海口": ("460100", ["haikou"]),
    "成都": ("510100", ["chengdu"]),
    "贵阳": ("520100", ["guiyang"]),
    "昆明": ("530100", ["kunming"]),
    "拉萨": ("540100", ["lhasa", "lasa"]),
    "西安": ("610100", ["xian", "sian"]),
    "兰州": ("620100", ["lanzhou"]),
    "西宁": ("630100", ["xining"]),
    "银川": ("640100", ["yinchuan"]),
    "乌鲁木齐": ("650100", ["urumqi", "wulumuqi"]),
    # 其他主要城市
    "深圳": ("440300", ["shenzhen"]),
    "苏州": ("320500", ["suzhou"]),
    "无锡": ("320200", ["wuxi"]),
    "常州": ("320400", ["changzhou"]),
    "南通": ("320600", ["nantong"]),
    "扬州": ("321000", ["yangzhou"]),
    "徐州": ("320300", ["xuzhou"]),
    "宁波": ("330200", ["ningbo"]),
    "温州": ("330300", ["wenzhou"]),
    "绍兴": ("330600", ["shaoxing"]),
    "嘉兴": ("330400", ["jiaxing"]),
    "金华": ("330700", ["jinhua"]),
    "义乌": ("330782", ["yiwu"]),
    "舟山": ("330900", ["zhoushan"]),
    "厦门": ("350200", ["xiamen", "amoy"]),
    "泉州": ("350500", ["quanzhou"]),
    "青岛": ("370200", ["qingdao", "tsingtao"]),
    "烟台": ("370600", ["yantai"]),
    "威海": ("371000", ["weihai"]),
    "潍坊": ("370700", ["weifang"]),
    "大连": ("210200", ["dalian"]),
    "东莞": ("441900", ["dongguan"]),
    "佛山": ("440600", ["foshan"]),
    "珠海": ("440400", ["zhuhai"]),
    "中山": ("442000", ["zhongshan"]),
    "惠州": ("441300", ["huizhou"]),
    "汕头": ("440500", ["shantou"]),
    "三亚": ("460200", ["sanya"]),
    "桂林": ("450300", ["guilin"]),
    "北海": ("450500", ["beihai"]),
    "洛阳": ("410300", ["luoyang"]),
    "开封": ("410200", ["kaifeng"]),
    "宜昌": ("420500", ["yichang"]),
    "襄阳": ("420600", ["xiangyang"]),
    "岳阳": ("430600", ["yueyang"]),
    "张家界": ("430800", ["zhangjiajie"]),
    "芜湖": ("340200", ["wuhu"]),
    "黄山": ("341000", ["huangshan"]),
    "景德镇": ("360200", ["jingdezhen"]),
    "九江": ("360400", ["jiujiang"]),
    "保定": ("130600", ["baoding"]),
    "唐山": ("130200", ["tangshan"]),
    "秦皇岛": ("130300", ["qinhuangdao"]),
    "承德": ("130800", ["chengde"]),
    "大同": ("140200", ["datong"]),
    "包头": ("150200", ["baotou"]),
    "鄂尔多斯": ("150600", ["ordos", "eerduosi"]),
    "乌兰察布": ("150900", ["ulanqab", "wulanchabu"]),
    "吉林": ("220200", ["jilin"]),
    "延吉": ("222401", ["yanji"]),
    "绵阳": ("510700", ["mianyang"]),
    "乐山": ("511100", ["leshan"]),
    "丽江": ("530700", ["lijiang"]),
    "大理": ("532901", ["dali"]),
    "西双版纳": ("532800", ["xishuangbanna"]),
    "遵义": ("520300", ["zunyi"]),
    "宝鸡": ("610300", ["baoji"]),
    "延安": ("610600", ["yanan"]),
    "敦煌": ("620982", ["dunhuang"]),
    "喀什": ("653101", ["kashgar", "kashi"]),
    "哈密": ("650500", ["hami"]),
    "中卫": ("640500", ["zhongwei"]),
    "廊坊": ("131000", ["langfang"]),
}

_TABLE = {alias: adcode for adcode, aliases in _CITIES.values() for alias in aliases}


def city_adcode(value: str) -> str:
    """The adcode for an English / pinyin city name, or ``value`` unchanged."""

    text = (value or "").replace("’", "'")
    if not text or not text.isascii():
        return value
    key = re.sub(r"[\s\-'_.]", "", text.lower())
    # 先整串查（kashi 本身以 shi 结尾），查不到再去掉末尾的 city / shi。
    return _TABLE.get(key) or _TABLE.get(re.sub(r"(city|shi)$", "", key)) or value
