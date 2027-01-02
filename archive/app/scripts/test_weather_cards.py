"""Run: .venv/bin/python -m unittest discover -s scripts -p test_weather_cards.py"""

import unittest

from uicard.server.tools.v2 import build_weather_cards, condition_of
from uicard.server.tools.weather import WEATHER_CONDITIONS, WEATHER_GROUPS


class WeatherCardTests(unittest.TestCase):
    def test_all_68_source_names_are_preserved_on_live_and_forecast_cards(self):
        self.assertEqual(len(WEATHER_CONDITIONS), 68)
        self.assertEqual(sum(map(len, WEATHER_GROUPS.values())), 68)
        for weather in WEATHER_CONDITIONS:
            with self.subTest(weather=weather):
                live = build_weather_cards({"lives": [{"city": "北京", "weather": weather, "temperature": "0"}]})[0]["card"]
                forecast = build_weather_cards({"forecasts": [{"city": "北京", "casts": [{"dayweather": weather, "daytemp": "2", "nighttemp": "-3"}]}]})[0]["card"]
                self.assertEqual(live["desc"], weather)
                self.assertEqual(forecast["desc"], weather)
                self.assertEqual(live["condition"], forecast["condition"])
                self.assertEqual(live["temp"], 0)
                self.assertEqual((forecast["high"], forecast["low"]), (2, -3))

    def test_distinct_phenomena_do_not_collapse_to_generic_rain_or_wind(self):
        expected = {
            "雷阵雨并伴有冰雹": "thunder", "冻雨": "rain",
            "雨夹雪": "sleet", "阵雨夹雪": "sleet", "雨雪天气": "sleet",
            "强沙尘暴": "sand", "扬沙": "sand", "浮尘": "sand",
            "严重霾": "haze", "特强浓雾": "fog", "龙卷风": "wind",
            "暴雪": "heavy-snow", "暴雨": "heavy-rain", "毛毛雨/细雨": "light-rain",
            "热": "overcast", "冷": "overcast", "未知": "overcast", "平静": "overcast",
            "未收录的描述": "overcast", "冰雹": "thunder", "沙尘暴转阴": "sand",
        }
        for weather, kind in expected.items():
            with self.subTest(weather=weather):
                self.assertEqual(condition_of(weather), kind)

    def test_forecast_preserves_date_wind_ids_and_orders_temperature_values(self):
        body = {"forecasts": [{"city": "北京", "casts": [{
            "date": "2026-11-07", "dayweather": "雨夹雪", "daytemp": "-5", "nighttemp": "1",
            "daywind": "东北", "daypower": "≤3",
        }]}]}
        item = build_weather_cards(body, start_index=9)[0]
        card = item["card"]
        self.assertEqual(item["card_id"], "w9")
        self.assertEqual((card["temp"], card["high"], card["low"]), (1, 1, -5))
        self.assertEqual(card["date"], "2026-11-07")
        self.assertEqual(card["wind"], "东北风≤3级")
        self.assertEqual((card["windDirection"], card["windPower"]), ("东北风", "≤3级"))
        self.assertNotIn("humidity", card)
        self.assertEqual(body["forecasts"][0]["casts"][0]["daytemp"], "-5")

    def test_clear_night_uses_moon_without_renaming_the_weather(self):
        for time, kind in (("2026-11-06 12:00:00", "sunny"), ("2026-11-06 21:00:00", "clear"), ("invalid", "sunny")):
            with self.subTest(time=time):
                card = build_weather_cards({"lives": [{"weather": "晴", "reporttime": time, "winddirection": "北", "windpower": "≤3"}]})[0]["card"]
                self.assertEqual(card["condition"], kind)
                self.assertEqual(card["desc"], "晴")
                self.assertEqual((card["windDirection"], card["windPower"]), ("北风", "≤3级"))

    def test_missing_temperature_does_not_become_zero(self):
        card = build_weather_cards({"lives": [{"weather": "未知", "temperature": ""}]})[0]["card"]
        self.assertNotIn("temp", card)


if __name__ == "__main__":
    unittest.main()
