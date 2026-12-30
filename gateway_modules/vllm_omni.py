import argparse
from urllib.parse import urlsplit, urlunsplit

import httpx
from fastapi import HTTPException


def requires_provider(path: str) -> bool:
    """Static HTML links bypass the app registry."""
    return path.startswith(("/mobile", "/static/mobile")) or path.rstrip("/") in {
        "/realtime",
        "/static/realtime/realtime.html",
        "/static/turnbased.html",
        "/static/half-duplex/half_duplex.html",
    }


def realtime_url(value):
    url = urlsplit(value)
    if url.scheme not in {"ws", "wss"} or not url.netloc or url.path != "/v1/realtime":
        raise argparse.ArgumentTypeError("expected ws(s)://host:port/v1/realtime")
    return value


def configure(ws_url, app, app_registry):
    if not ws_url:
        return None

    url = urlsplit(ws_url)
    health_url = urlunsplit(("https" if url.scheme == "wss" else "http", url.netloc, "/health", "", ""))

    async def health():
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                response = await client.get(health_url)
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail="vLLM-Omni is unavailable") from exc
        return {"status": "healthy"}

    app.add_api_route("/api/vllm_omni/health", health)
    app_registry.lock_disabled("turnbased")
    app_registry.lock_disabled("half_duplex_audio")
    return {"url": ws_url}
