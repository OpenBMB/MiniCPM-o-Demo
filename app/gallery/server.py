"""场景服务入口：只提供接口，页面由 playground 提供并把 ``/api/demos``、``/demos`` 转发到这里。

启动（仓库根目录）::

    .venv/bin/python -m gallery.server --port 10032

各场景自己的配置见其 ``<场景>/server/``（如 uicard 的 ``AGENT_TOOLS_CONFIG``、subagent 的 ``SUBAGENT_CLAUDE_*``）。
"""

from __future__ import annotations

import argparse
import logging
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI

from gallery.mounting import install_gallery
from gallery.tts import start_warmup

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

# Provider URLs may contain server-side API keys; suppress request URL logging.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    start_warmup()
    yield


app = FastAPI(
    title="MiniCPM-o Scene Service",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)
install_gallery(app)


@app.get("/health", include_in_schema=False)
async def health() -> dict:
    return {"status": "healthy"}


def main() -> None:
    parser = argparse.ArgumentParser(description="MiniCPM-o 场景服务")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=10032)
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
