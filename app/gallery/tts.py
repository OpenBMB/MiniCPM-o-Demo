"""Minimal Italian TTS endpoint backed by KittenTTS 2 Mini (ONNX).

Used by the web app as a pronunciation fallback when the UI language is Italian:
the model still returns Italian text, while the browser plays this WAV instead
of the model's native talker audio.

KittenTTS 2 Mini is Apache-2.0 licensed (KittenML); it runs locally on CPU with
onnxruntime and the bundled espeak-ng Italian phonemizer.
"""

from __future__ import annotations

import asyncio
import io
import logging
import os
import threading
import wave
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from gallery.italian_text import normalize_italian_text

logger = logging.getLogger("gallery.tts")

MAX_TEXT_CHARS = 2000
TTS_TIMEOUT_S = 30.0
TTS_LOCK_TIMEOUT_S = 25.0
DEFAULT_MODEL_DIR = "/opt/kitten-tts-2-mini"
DEFAULT_VOICE = "Giulia"
SAMPLE_RATE = 24000
VOICES = (
    "Giulia",
    "Chiara",
    "Marco",
    "Luca",
    "Eleanor",
    "Martha",
    "Serena",
    "Iris",
    "Grace",
    "Edith",
    "Diana",
    "Otis",
    "Vincent",
)
VOICE_BY_LOWER = {voice.lower(): voice for voice in VOICES}
FADE_SECONDS = 0.006

router = APIRouter(prefix="/api/demos")

_model = None
_model_lock = threading.Lock()


class TtsBusyError(RuntimeError):
    """Raised when the serialized TTS worker is already busy."""


def _get_model():
    global _model
    if _model is not None:
        return _model
    try:
        from kittenml.kittentts2_tiny import KittenTTS2Tiny
    except ImportError as exc:
        raise RuntimeError("kittenml is not installed") from exc
    model_dir = Path(os.environ.get("KITTEN_TTS_DIR", DEFAULT_MODEL_DIR))
    if not (model_dir / "config.json").is_file():
        raise FileNotFoundError(f"KittenTTS model directory not found: {model_dir}")
    _model = KittenTTS2Tiny(str(model_dir), backend="cpu")
    return _model


def _configured_voice() -> str:
    raw = os.environ.get("KITTEN_TTS_VOICE", DEFAULT_VOICE).strip()
    voice = VOICE_BY_LOWER.get(raw.lower())
    if voice is None:
        logger.warning("Unsupported KITTEN_TTS_VOICE %r, using %s", raw, DEFAULT_VOICE)
        return DEFAULT_VOICE
    return voice


def _apply_fade(samples, sample_rate: int):
    import numpy as np

    fade = int(sample_rate * FADE_SECONDS)
    if fade < 2 or samples.size <= fade * 2:
        return samples
    ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
    samples[:fade] *= ramp
    samples[-fade:] *= ramp[::-1]
    return samples


def _synthesize(text: str, voice: str) -> bytes:
    if not _model_lock.acquire(timeout=TTS_LOCK_TIMEOUT_S):
        raise TtsBusyError("TTS is busy, retry shortly")
    try:
        model = _get_model()
        audio = model.generate(
            text,
            voice=voice,
            language="it",
            speed=1.0,
        )
        if getattr(audio, "size", 0) == 0:
            raise ValueError("TTS produced no audio")
        import numpy as np

        sample_rate = int(getattr(model, "sample_rate", SAMPLE_RATE))
        samples = np.asarray(audio, dtype=np.float32).reshape(-1).copy()
        # KittenTTS pads each clip with a few hundred ms of silence. Trimming
        # at the edges keeps short streamed phrases from sounding interrupted.
        peak = float(np.max(np.abs(samples))) if samples.size else 0.0
        if peak > 0:
            threshold = max(0.002, peak * 0.01)
            active = np.flatnonzero(np.abs(samples) > threshold)
            if active.size:
                pad = int(sample_rate * 0.04)
                start = max(0, int(active[0]) - pad)
                end = min(samples.size, int(active[-1]) + pad)
                samples = samples[start:end]
        samples = _apply_fade(samples, sample_rate)
        pcm = np.round(np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2")
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(sample_rate)
            wav_file.writeframes(pcm.tobytes())
        return buffer.getvalue()
    finally:
        _model_lock.release()


def warmup_tts() -> None:
    """Load the model and run a short synthesis so the first request is fast."""

    try:
        _synthesize("Ciao.", _configured_voice())
        logger.info("KittenTTS warm-up complete")
    except Exception as exc:  # noqa: BLE001 - warm-up must never crash the server
        logger.warning("KittenTTS warm-up failed: %s", exc)


def start_warmup() -> None:
    """Start warm-up on a daemon thread without blocking application startup."""

    if os.environ.get("KITTEN_TTS_WARMUP", "1").strip().lower() in {"0", "false", "no", "off"}:
        return
    thread = threading.Thread(target=warmup_tts, name="kitten-tts-warmup", daemon=True)
    thread.start()


class TtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    voice: str | None = Field(default=None, max_length=64)


@router.post("/tts")
async def synthesize_italian(request: TtsRequest) -> Response:
    text = normalize_italian_text(request.text).strip()
    if not text or not any(character.isalnum() for character in text):
        raise HTTPException(status_code=400, detail="text must contain speakable characters")
    if request.voice is not None and request.voice.strip():
        voice = VOICE_BY_LOWER.get(request.voice.strip().lower())
        if voice is None:
            raise HTTPException(
                status_code=400,
                detail=f"unsupported voice; available: {', '.join(VOICES)}",
            )
    else:
        voice = _configured_voice()
    try:
        async with asyncio.timeout(TTS_TIMEOUT_S):
            audio = await asyncio.to_thread(_synthesize, text, voice)
    except TtsBusyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail="TTS timed out") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"TTS failed: {exc}") from exc
    return Response(
        content=audio,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )
