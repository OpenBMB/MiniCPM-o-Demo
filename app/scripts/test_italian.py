"""Run: .venv/bin/python -m unittest discover -s scripts -p test_italian.py"""

import asyncio
import json
import os
from pathlib import Path
import time
import unittest
from unittest.mock import AsyncMock, patch
import wave
import io

import numpy as np
from fastapi import HTTPException

from gallery import tts
from gallery.italian_text import (
    italian_cardinal,
    italian_ordinal,
    join_italian_chunks,
    normalize_italian_spacing,
    normalize_italian_text,
)
from gallery.titles import MAX_TITLE, PROMPTS, clean_title
from uicard.server.tools import v2
from uicard.server.tools.executor import SHOW_CARD_RESULT, SHOW_CARD_RESULT_EN, SHOW_CARD_RESULT_IT
from uicard.server.tools.v2 import build_weather_cards


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "playground" / "tests" / "fixtures" / "italian-normalizer-cases.json"


class ItalianNormalizerTests(unittest.TestCase):
    def test_python_matches_shared_fixture(self):
        data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.assertGreater(len(data["text"]), 20)
        for row in data["text"]:
            with self.subTest(text=row["input"], complete=row["complete"]):
                self.assertEqual(
                    normalize_italian_text(row["input"], complete=row["complete"]),
                    row["expected"],
                )
        for row in data["spacing"]:
            with self.subTest(spacing=row["input"]):
                self.assertEqual(normalize_italian_spacing(row["input"]), row["expected"])
        for row in data["joining"]:
            with self.subTest(joining=row["parts"]):
                joined = ""
                for part in row["parts"]:
                    joined = join_italian_chunks(joined, part)
                self.assertEqual(joined, row["expected"])

    def test_regressions(self):
        self.assertEqual(italian_cardinal(23000), "ventitremila")
        self.assertEqual(italian_cardinal(103000), "centotremila")
        self.assertEqual(italian_cardinal(23000000), "ventitré milioni")
        self.assertEqual(italian_ordinal(23000), "ventitremillesimo")
        self.assertEqual(normalize_italian_text("La squadra unita ha vinto"), "La squadra unita ha vinto")
        self.assertEqual(normalize_italian_text("Sara caffe lunedi perche c'e piu"), "Sara caffè lunedì perché c'è più")
        self.assertEqual(normalize_italian_text("SARA Sara sara"), "SARA Sara sarà")
        self.assertEqual(
            normalize_italian_text("Visita https://example.com/a,b?x=1, scrivi a info@example.com."),
            "Visita https://example.com/a,b?x=1, scrivi a info@example.com.",
        )
        self.assertEqual(normalize_italian_text("I have twenty", complete=False), "I have twenty")
        self.assertEqual(normalize_italian_text("I have twenty.", complete=True), "I have venti.")


class ItalianTitlesTests(unittest.TestCase):
    def test_italian_title_prompt_and_cleanup(self):
        self.assertEqual(MAX_TITLE["it"], 40)
        self.assertIn("italiano", PROMPTS["it"].lower())
        self.assertEqual(clean_title("Titolo: Meteo a Roma oggi.", "it"), "Meteo a Roma oggi")
        self.assertEqual(clean_title("TITOLO:   Cena stasera   ", "it"), "Cena stasera")
        self.assertEqual(len(clean_title("parola " * 20, "it")), 40)


class ItalianWeatherAndCardTests(unittest.TestCase):
    def test_weather_day_labels_follow_language(self):
        body = {
            "forecasts": [
                {
                    "city": "Roma",
                    "casts": [
                        {"date": "2026-11-06", "dayweather": "晴", "daytemp": "18", "nighttemp": "10"},
                        {"date": "2026-11-07", "dayweather": "多云", "daytemp": "17", "nighttemp": "9"},
                        {"date": "2026-11-08", "dayweather": "阴", "daytemp": "16", "nighttemp": "8"},
                        {"date": "2026-11-09", "dayweather": "小雨", "daytemp": "15", "nighttemp": "7"},
                    ],
                }
            ]
        }
        italian = build_weather_cards(body, lang="it")
        self.assertEqual([card["label"] for card in italian], ["Oggi", "Domani", "Dopodomani", "2026-11-09"])
        chinese = build_weather_cards(body)
        self.assertEqual([card["label"] for card in chinese], ["今天", "明天", "后天", "2026-11-09"])
        self.assertEqual([card["label"] for card in build_weather_cards(body, lang="en")], ["今天", "明天", "后天", "2026-11-09"])
        live = {"lives": [{"city": "Roma", "weather": "晴", "reporttime": "2026-11-06 12:00:00"}]}
        self.assertEqual(build_weather_cards(live, lang="it")[0]["label"], "Oggi")
        self.assertEqual(build_weather_cards(live)[0]["label"], "今天")

    def test_weather_tool_and_show_card_receipt_use_italian(self):
        body = {
            "status": "1",
            "forecasts": [{"city": "Roma", "casts": [{"date": "2026-11-06", "dayweather": "晴"}]}],
        }
        with patch.object(v2.v1, "_amap_weather", new_callable=AsyncMock, return_value=json.dumps(body)):
            result = asyncio.run(v2.execute_tool_v2(
                "amap_weather",
                {"city": "Roma", "extensions": "all"},
                {"lang": "it", "weather_live": False, "amap_weather_delay_enabled": False},
            ))
        self.assertIsNone(result["error"])
        self.assertEqual(result["cards"][0]["card"]["dateLabel"], "2026-11-06")
        self.assertEqual(json.loads(result["content"])["cards"][0]["label"], "Oggi")

        card = {"type": "hint", "title": "Ciao", "body": "Prova", "tone": "info"}
        for lang, expected in (("it", SHOW_CARD_RESULT_IT), ("en", SHOW_CARD_RESULT_EN), ("zh", SHOW_CARD_RESULT)):
            with self.subTest(lang=lang):
                result = asyncio.run(v2.execute_tool_v2("show_card", {"card": card}, {"lang": lang}))
                self.assertEqual(result["content"], expected)
                self.assertEqual(result["card"]["title"], "Ciao")


class ItalianTtsTests(unittest.TestCase):
    def test_synthesize_writes_mono_24khz_wav_with_fade(self):
        class FakeModel:
            sample_rate = 24000

            def generate(self, text, **kwargs):
                self.call = (text, kwargs)
                samples = np.zeros(2400, dtype=np.float32)
                samples[200:2200] = 0.5
                return samples

        model = FakeModel()
        with patch.object(tts, "_model", model), patch.object(tts, "_model_lock", tts.threading.Lock()):
            data = tts._synthesize("Ciao.", "Giulia")
        self.assertEqual(model.call[0], "Ciao.")
        self.assertEqual(model.call[1]["voice"], "Giulia")
        self.assertEqual(model.call[1]["language"], "it")
        with wave.open(io.BytesIO(data), "rb") as wav:
            self.assertEqual(wav.getframerate(), 24000)
            self.assertEqual(wav.getnchannels(), 1)
            self.assertEqual(wav.getsampwidth(), 2)
            frame_count = wav.getnframes()
            samples = np.frombuffer(wav.readframes(frame_count), dtype="<i2")
        self.assertGreater(frame_count, 0)
        self.assertEqual(int(samples[0]), 0)
        self.assertEqual(int(samples[-1]), 0)

    def test_apply_fade(self):
        samples = np.ones(1000, dtype=np.float32)
        faded = tts._apply_fade(samples, 24000)
        self.assertEqual(faded[0], 0.0)
        self.assertEqual(faded[-1], 0.0)
        self.assertEqual(faded[500], 1.0)
        self.assertLess(faded[1], 1.0)
        self.assertLess(faded[-2], 1.0)

    def test_request_validation_normalizes_text_and_voice(self):
        req = tts.TtsRequest(text="  Ciao , come stai ?  ", voice="chiara")
        with patch.object(tts, "_synthesize", return_value=b"wav-bytes") as synth:
            response = asyncio.run(tts.synthesize_italian(req))
        self.assertEqual(response.body, b"wav-bytes")
        self.assertEqual(response.media_type, "audio/wav")
        self.assertEqual(response.headers["cache-control"], "no-store")
        synth.assert_called_once_with("Ciao, come stai?", "Chiara")

    def test_configured_voice_is_validated(self):
        with patch.dict(os.environ, {"KITTEN_TTS_VOICE": "luca"}):
            self.assertEqual(tts._configured_voice(), "Luca")
        with patch.dict(os.environ, {"KITTEN_TTS_VOICE": "unknown-voice"}):
            with self.assertLogs("gallery.tts", level="WARNING"):
                self.assertEqual(tts._configured_voice(), "Giulia")
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(tts._configured_voice(), "Giulia")
        with patch.object(tts, "_synthesize", return_value=b"wav") as synth:
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(tts.synthesize_italian(tts.TtsRequest(text="Ciao", voice="nobody")))
            self.assertEqual(raised.exception.status_code, 400)
            self.assertIn("unsupported voice", raised.exception.detail)
            synth.assert_not_called()

    def test_punctuation_only_text_is_rejected(self):
        for text in ("... !?", "   ", "???"):
            with self.subTest(text=text):
                with patch.object(tts, "_synthesize", return_value=b"wav") as synth:
                    with self.assertRaises(HTTPException) as raised:
                        asyncio.run(tts.synthesize_italian(tts.TtsRequest(text=text)))
                    self.assertEqual(raised.exception.status_code, 400)
                    synth.assert_not_called()

    def test_busy_timeout_and_lock_errors(self):
        with patch.object(tts, "_synthesize", side_effect=tts.TtsBusyError("TTS is busy")):
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(tts.synthesize_italian(tts.TtsRequest(text="Ciao")))
            self.assertEqual(raised.exception.status_code, 503)

        def slow(text, voice):
            time.sleep(0.05)
            return b"late"

        with patch.object(tts, "_synthesize", side_effect=slow), patch.object(tts, "TTS_TIMEOUT_S", 0.005):
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(tts.synthesize_italian(tts.TtsRequest(text="Ciao")))
            self.assertEqual(raised.exception.status_code, 504)

        lock = tts.threading.Lock()
        lock.acquire()
        try:
            with patch.object(tts, "_model_lock", lock), patch.object(tts, "TTS_LOCK_TIMEOUT_S", 0.005):
                with self.assertRaises(tts.TtsBusyError):
                    tts._synthesize("Ciao", "Giulia")
        finally:
            lock.release()

    def test_warmup_failure_is_swallowed(self):
        with patch.object(tts, "_synthesize", side_effect=RuntimeError("boom")):
            with self.assertLogs("gallery.tts", level="WARNING"):
                tts.warmup_tts()


if __name__ == "__main__":
    unittest.main()
