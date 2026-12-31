"""会话取名：页面把一段会话的文字记录发过来，这里请一个小模型起个短标题。

小模型的地址和密钥写在配置文件里（默认 ``configs/title_model.env``，可用 ``TITLE_MODEL_CONFIG`` 指定别处），
格式见 ``gallery/title_model.env.example``。每次请求都重新读文件，改完不用重启。没配好时接口回 503，页面保持「会话 N」。
小模型走 OpenAI 兼容的 chat/completions 接口。
"""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger("gallery.titles")

DEFAULT_CONFIG = Path(__file__).resolve().parent.parent / "configs" / "title_model.env"
MAX_TITLE = {"zh": 12, "en": 40, "it": 40}

PROMPTS = {
    "zh": (
        "下面是一段语音对话的文字记录。用户说的话没有转写，记录里只有助手说的话、助手的思考和调用过的工具，"
        "请据此推断用户想做什么，给这段会话起一个简短的中文标题。\n"
        "要求：不超过 12 个字；直接概括事情（如「北京今天天气」「附近的川菜馆」）；不要标点、引号和「会话」「对话」这类字；只输出标题。"
    ),
    "en": (
        "Below is the text record of a voice conversation. The user's words were not transcribed; the record only has "
        "what the assistant said, its thinking and the tools it called. Infer what the user wanted and give the "
        "conversation a short English title.\n"
        "Rules: at most 6 words; name the topic directly (e.g. \"Beijing weather today\"); no quotes, no trailing "
        "punctuation, no words like \"conversation\" or \"chat\"; output only the title."
    ),
    "it": (
        "Di seguito c'è il testo di una conversazione vocale. Le parole dell'utente non sono state trascritte; il "
        "testo contiene solo ciò che ha detto l'assistente, i suoi pensieri e gli strumenti che ha chiamato. "
        "Deduci cosa voleva l'utente e assegna alla conversazione un breve titolo in italiano.\n"
        "Regole: massimo 6 parole; nomina direttamente l'argomento (ad es. \"Meteo a Roma oggi\"); niente virgolette, "
        "niente punteggiatura finale, niente parole come \"conversazione\" o \"chat\"; restituisci solo il titolo."
    ),
}


class TitleRequest(BaseModel):
    transcript: str = Field(max_length=8000)
    lang: str = "zh"


def read_config() -> dict[str, str]:
    path = Path(os.environ.get("TITLE_MODEL_CONFIG") or DEFAULT_CONFIG)
    values: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip("\"'")
    return values


def completions_url(url: str) -> str:
    url = url.rstrip("/")
    return url if url.endswith("/chat/completions") else f"{url}/chat/completions"


def clean_title(text: str, lang: str) -> str:
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    text = text.strip().splitlines()[0] if text.strip() else ""
    text = re.sub(r"^(标题|title|titolo)\s*[:：]\s*", "", text, flags=re.I)
    text = text.strip(" \t\"'“”‘’「」『』《》*#。.，,！!？?：:；;")
    limit = MAX_TITLE.get(lang, MAX_TITLE["zh"])
    return text[:limit].rstrip() if len(text) > limit else text


router = APIRouter(prefix="/api/demos")


@router.post("/_title")
async def make_title(request: TitleRequest) -> dict[str, Any]:
    config = read_config()
    url, model = config.get("TITLE_MODEL_URL"), config.get("TITLE_MODEL_NAME")
    if not url or not model:
        raise HTTPException(status_code=503, detail="还没配置取名用的小模型（configs/title_model.env）")
    lang = request.lang if request.lang in PROMPTS else "zh"
    headers = {"Content-Type": "application/json"}
    if config.get("TITLE_MODEL_API_KEY"):
        headers["Authorization"] = f"Bearer {config['TITLE_MODEL_API_KEY']}"
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": PROMPTS[lang]},
            {"role": "user", "content": request.transcript},
        ],
        "temperature": 0.3,
        # The configured model may spend output tokens on reasoning before the title.
        # 64 tokens can end with finish_reason=length and an empty content field.
        "max_tokens": 256,
        "stream": False,
    }
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(completions_url(url), json=body, headers=headers)
        if response.is_error:
            # 带上服务自己说的原因（如密钥不对、模型名不存在），方便查。
            raise ValueError(f"HTTP {response.status_code}：{response.text[:300]}")
        content = response.json()["choices"][0]["message"]["content"] or ""
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
        logger.warning("[titles] 取名失败: %s", exc)
        raise HTTPException(status_code=502, detail=f"取名的小模型调用失败：{exc}") from exc
    title = clean_title(content, lang)
    if not title:
        raise HTTPException(status_code=502, detail="小模型没给出标题")
    return {"title": title}
