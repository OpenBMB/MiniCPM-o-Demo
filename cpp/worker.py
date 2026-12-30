from __future__ import annotations

import argparse
import asyncio
import contextlib
import copy
import json
import logging
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import urlsplit, urlunsplit

import httpx
import uvicorn
import websockets
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from websockets.exceptions import ConnectionClosed


logger = logging.getLogger("minicpmo-cpp-worker")
DEFAULT_MODEL_ID = "MiniCPM-o-5.5"
CAPABILITIES = ["chat", "streaming", "half_duplex_audio", "audio_duplex", "omni_duplex"]
FIRST_FRAME_TIMEOUT_S = 30.0
BACKEND_INIT_TIMEOUT_S = 30.0
BACKEND_CLOSE_TIMEOUT_S = 30.0
BACKEND_WS_CLOSE_TIMEOUT_S = 5.0
FC_UPSTREAM_TYPES = (
    "tool_result",
    "tool_result.delta",
    "tool_result.done",
    "standalone_event",
)
VOICE_KEYS = {
    "voice",
    "ref_audio",
    "ref_audio_path",
    "ref_audio_base64",
    "prompt_wav_path",
    "tts_ref",
    "tts_ref_audio",
    "tts_ref_audio_base64",
    "tts_ref_audio_path",
}


def _error_payload(code: str, message: str, error_type: str = "server_error") -> dict[str, Any]:
    return {
        "type": "error",
        "error": {"code": code, "message": message, "type": error_type},
    }


def _closed_event(reason: str, session_id: str = "") -> dict[str, Any]:
    event: dict[str, Any] = {"type": "session.closed", "reason": reason}
    if session_id:
        event["session_id"] = session_id
    return event


def _backend_ws_url(raw: str) -> str:
    parsed = urlsplit(raw.strip())
    if parsed.scheme in ("http", "ws"):
        scheme = "ws"
    elif parsed.scheme in ("https", "wss"):
        scheme = "wss"
    else:
        raise ValueError(f"unsupported backend server URL: {raw}")
    path = parsed.path.rstrip("/")
    if not path:
        path = "/backend"
    elif not path.endswith("/backend"):
        path += "/backend"
    return urlunsplit((scheme, parsed.netloc, path, parsed.query, ""))


def _backend_http_base(raw: str) -> str:
    parsed = urlsplit(raw.strip())
    if parsed.scheme in ("http", "ws"):
        scheme = "http"
    elif parsed.scheme in ("https", "wss"):
        scheme = "https"
    else:
        raise ValueError(f"unsupported backend server URL: {raw}")
    path = parsed.path.rstrip("/")
    if path.endswith("/backend"):
        path = path[: -len("/backend")].rstrip("/")
    return urlunsplit((scheme, parsed.netloc, path, "", ""))


async def _accept(websocket: WebSocket) -> None:
    requested = websocket.scope.get("subprotocols") or []
    subprotocol = "map.realtime" if "map.realtime" in requested else None
    await websocket.accept(subprotocol=subprotocol)


def _normalize_init_payload(payload: dict[str, Any], query: Any) -> dict[str, Any]:
    normalized = copy.deepcopy(payload)
    normalized.pop("session_id", None)
    for key in list(normalized):
        if key in VOICE_KEYS or key.startswith("ref_audio"):
            normalized.pop(key, None)
    if not normalized.get("mode"):
        normalized["mode"] = "full_duplex"
    if normalized.get("fc_duplex") is True and not normalized.get("input_mode"):
        source_mode = str(query.get("source_mode") or query.get("mode") or "").strip().lower()
        if source_mode in ("omni", "video"):
            normalized["input_mode"] = "omni"
        elif source_mode == "audio":
            normalized["input_mode"] = "audio"
    return normalized


def _wrap_fc_upstream_event(event: dict[str, Any]) -> dict[str, Any] | None:
    msg_type = str(event.get("type") or "")
    if msg_type in FC_UPSTREAM_TYPES:
        bare = msg_type
    elif msg_type.startswith("input.") and msg_type[len("input.") :] in FC_UPSTREAM_TYPES:
        bare = msg_type[len("input.") :]
    else:
        return None
    input_payload = {key: value for key, value in event.items() if key != "type"}
    input_payload["type"] = bare
    return {"type": "input.append", "input": input_payload}


def _abort_websocket(ws: Any) -> None:
    transport = getattr(ws, "transport", None)
    if transport is not None:
        with contextlib.suppress(Exception):
            transport.abort()


async def _request_backend_close(
    backend_http_base: str, session_id: str, reason: str
) -> None:
    if not session_id:
        return
    try:
        async with httpx.AsyncClient(timeout=BACKEND_CLOSE_TIMEOUT_S) as client:
            response = await client.post(
                f"{backend_http_base}/sessions/{session_id}/close",
                json={"reason": reason},
            )
            if response.status_code != 404:
                response.raise_for_status()
    except Exception as exc:
        logger.debug("backend close request failed: %s", exc)


async def _close_backend_ws(
    ws: Any, timeout: float = BACKEND_WS_CLOSE_TIMEOUT_S
) -> None:
    close = getattr(ws, "close", None)
    wait_closed = getattr(ws, "wait_closed", None)
    try:
        if callable(close):
            await asyncio.wait_for(close(), timeout=timeout)
        if callable(wait_closed):
            await asyncio.wait_for(wait_closed(), timeout=timeout)
        return
    except asyncio.CancelledError:
        _abort_websocket(ws)
        raise
    except Exception as exc:
        logger.debug("graceful backend websocket close failed: %s", exc)
    _abort_websocket(ws)


async def _read_backend_event(backend: Any) -> dict[str, Any]:
    raw = await backend.recv()
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    event = json.loads(raw)
    if not isinstance(event, dict):
        raise ValueError("backend event must be a JSON object")
    return event


class Bridge:
    def __init__(
        self,
        client: WebSocket,
        backend: Any,
        *,
        backend_http_base: str,
        session_id: str,
        on_closing: Callable[[], None] | None = None,
    ) -> None:
        self.client = client
        self.backend = backend
        self.backend_http_base = backend_http_base
        self.session_id = session_id
        self.on_closing = on_closing
        self.client_disconnected = False
        self.closing = False
        self.close_reason = "bridge_closed"
        self.session_closed_sent = False
        self.backend_closed_event: dict[str, Any] | None = None
        self.backend_closed = False

    def _mark_closing(self) -> None:
        if self.on_closing is not None:
            self.on_closing()

    async def send_client(self, event: dict[str, Any]) -> bool:
        if self.client_disconnected:
            return False
        try:
            await self.client.send_json(event)
            return True
        except Exception:
            self.client_disconnected = True
            return False

    async def close_backend(self, reason: str) -> None:
        if self.backend_closed:
            return
        self.backend_closed = True
        await asyncio.gather(
            _request_backend_close(self.backend_http_base, self.session_id, reason),
            _close_backend_ws(self.backend),
        )

    async def pump_client(self) -> None:
        while True:
            try:
                message = await self.client.receive()
            except WebSocketDisconnect:
                self.client_disconnected = True
                self._mark_closing()
                return
            if message["type"] == "websocket.disconnect":
                self.client_disconnected = True
                self._mark_closing()
                return
            text = message.get("text")
            if text is None:
                continue
            try:
                event = json.loads(text)
            except json.JSONDecodeError:
                await self.send_client(
                    _error_payload("invalid_json", "Invalid JSON frame", "client_error")
                )
                continue
            if not isinstance(event, dict):
                await self.send_client(
                    _error_payload("invalid_event", "Event must be a JSON object", "client_error")
                )
                continue

            event_type = event.get("type")
            if event_type == "session.close":
                self.close_reason = str(event.get("reason") or "client_closed")
                self.closing = True
                self._mark_closing()
                return
            if event_type == "input.append":
                await self.backend.send(json.dumps(event))
                continue
            wrapped = _wrap_fc_upstream_event(event)
            if wrapped is not None:
                await self.backend.send(json.dumps(wrapped))
                continue
            if event_type == "session.init":
                logger.warning("Ignoring duplicate session.init")
                continue
            logger.warning("Ignoring unsupported client event type: %s", event_type)

    async def pump_backend(self) -> None:
        try:
            while True:
                try:
                    event = await _read_backend_event(self.backend)
                except json.JSONDecodeError:
                    logger.warning("backend sent invalid JSON")
                    continue
                except ValueError as exc:
                    logger.warning("%s", exc)
                    continue
                event_type = event.get("type")
                if event_type == "session.created" and event.get("session_id"):
                    self.session_id = str(event["session_id"])
                if event_type == "session.closed":
                    self.backend_closed_event = event
                    self._mark_closing()
                    return
                if not await self.send_client(event):
                    return
        except ConnectionClosed:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("backend reader failed: %s", exc)

    async def run(self) -> None:
        tasks = [
            asyncio.create_task(self.pump_client()),
            asyncio.create_task(self.pump_backend()),
        ]
        try:
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            self._mark_closing()
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for task in done:
                if task.cancelled():
                    continue
                exc = task.exception()
                if isinstance(exc, Exception) and not isinstance(
                    exc, (WebSocketDisconnect, ConnectionClosed)
                ):
                    logger.debug("bridge task finished with error: %s", exc)
        finally:
            self._mark_closing()
            if self.client_disconnected:
                reason = "client_disconnected"
            elif self.closing:
                reason = self.close_reason
            elif self.backend_closed_event is not None:
                reason = str(self.backend_closed_event.get("reason") or "backend_closed")
            else:
                reason = "backend_disconnected"

            await self.close_backend(reason)

            if not self.client_disconnected:
                if not self.session_closed_sent:
                    self.session_closed_sent = True
                    event = (
                        self.backend_closed_event
                        if self.backend_closed_event is not None
                        else _closed_event(reason, self.session_id)
                    )
                    await self.send_client(event)
                with contextlib.suppress(Exception):
                    await self.client.close()


@dataclass
class WorkerConfig:
    host: str = "127.0.0.1"
    port: int = 22465
    backend_server_url: str = "http://127.0.0.1:19095"
    gateway_url: str = ""
    worker_id: str = ""
    model_id: str = DEFAULT_MODEL_ID
    gpu_group: str = "local"
    log_level: str = "info"


class WorkerState:
    def __init__(self, config: WorkerConfig) -> None:
        self.config = config
        self.busy = False
        self.closing = False
        self._idle_event: asyncio.Event | None = None

    def acquire(self) -> None:
        if self._idle_event is None:
            self._idle_event = asyncio.Event()
        self.busy = True
        self.closing = False
        self._idle_event.clear()

    def mark_closing(self) -> None:
        if self.busy:
            self.closing = True

    def release(self) -> None:
        self.busy = False
        self.closing = False
        if self._idle_event is not None:
            self._idle_event.set()

    async def wait_idle(self) -> None:
        if self._idle_event is not None:
            await self._idle_event.wait()


def _registration_payload(config: WorkerConfig) -> dict[str, Any]:
    host = config.host
    if host in ("0.0.0.0", "::"):
        host = "127.0.0.1"
    return {
        "endpoint": f"{host}:{config.port}",
        "gpu_group": config.gpu_group,
        "labels": {"model": config.model_id, "runtime": "cpp"},
        "model_id": config.model_id,
        "model_info": {"model_id": config.model_id, "runtime": "cpp"},
        "capabilities": CAPABILITIES,
    }


async def _register_loop(config: WorkerConfig) -> None:
    if not config.gateway_url:
        return
    url = f"{config.gateway_url.rstrip('/')}/internal/workers/{config.worker_id}"
    async with httpx.AsyncClient(timeout=5.0) as client:
        while True:
            try:
                response = await client.put(url, json=_registration_payload(config))
                response.raise_for_status()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("gateway registration failed: %s", exc)
            await asyncio.sleep(10)


def create_app(config: WorkerConfig) -> FastAPI:
    state = WorkerState(config)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        task = asyncio.create_task(_register_loop(config)) if config.gateway_url else None
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(lifespan=lifespan)
    app.state.worker = state

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "healthy",
            "worker_status": "busy" if state.busy else "idle",
            "model_loaded": True,
            "model_id": config.model_id,
            "capabilities": CAPABILITIES,
        }

    @app.get("/v1/models")
    async def models() -> dict[str, Any]:
        return {
            "object": "list",
            "data": [
                {
                    "id": config.model_id,
                    "object": "model",
                    "owned_by": "openbmb",
                    "capabilities": {
                        "modes": ["audio", "omni"],
                        "request_types": ["audio_duplex", "omni_duplex"],
                    },
                }
            ],
        }

    async def handle_realtime(websocket: WebSocket) -> None:
        if state.busy and state.closing:
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(
                    state.wait_idle(), timeout=BACKEND_CLOSE_TIMEOUT_S
                )
        if state.busy:
            await _accept(websocket)
            await websocket.send_json(_error_payload("server_busy", "Worker is busy"))
            await websocket.close(code=1013)
            return

        state.acquire()
        try:
            await _handle_session(websocket, state)
        finally:
            state.release()

    @app.websocket("/v1/worker/duplex")
    async def worker_duplex(websocket: WebSocket) -> None:
        await handle_realtime(websocket)

    @app.websocket("/v1/realtime")
    async def realtime(websocket: WebSocket) -> None:
        await handle_realtime(websocket)

    return app


async def _send_session_error(websocket: WebSocket, code: str, message: str, close_code: int) -> None:
    with contextlib.suppress(Exception):
        await websocket.send_json(_error_payload(code, message))
        await websocket.close(code=close_code)


async def _initialize_backend(
    backend: Any,
    init_payload: dict[str, Any],
    websocket: WebSocket,
) -> tuple[str, bool]:
    await backend.send(json.dumps({"type": "session.init", "payload": init_payload}))
    while True:
        try:
            event = await asyncio.wait_for(_read_backend_event(backend), timeout=BACKEND_INIT_TIMEOUT_S)
        except asyncio.TimeoutError as exc:
            raise RuntimeError("Timed out waiting for backend session.created") from exc
        event_type = event.get("type")
        await websocket.send_json(event)
        if event_type in ("session.created", "initialized"):
            return str(event.get("session_id") or ""), False
        if event_type in ("session.closed", "error"):
            return str(event.get("session_id") or ""), True
        logger.warning("Backend sent %s before session.created; forwarding", event_type)


async def _handle_session(websocket: WebSocket, state: WorkerState) -> None:
    config = state.config
    backend = None
    session_id = ""
    bridge: Bridge | None = None
    try:
        await _accept(websocket)
        try:
            first_message = await asyncio.wait_for(
                websocket.receive(), timeout=FIRST_FRAME_TIMEOUT_S
            )
        except asyncio.TimeoutError:
            await _send_session_error(
                websocket, "session_init_timeout", "Timed out waiting for session.init", 1008
            )
            return

        if first_message["type"] == "websocket.disconnect":
            return
        first_text = first_message.get("text")
        if first_text is None:
            await _send_session_error(
                websocket, "invalid_session_init", "Expected a JSON session.init frame", 1008
            )
            return
        try:
            first_event = json.loads(first_text)
        except json.JSONDecodeError:
            await _send_session_error(
                websocket, "invalid_session_init", "Invalid JSON in session.init", 1008
            )
            return
        if not isinstance(first_event, dict):
            await _send_session_error(
                websocket, "invalid_session_init", "Session frame must be a JSON object", 1008
            )
            return

        first_type = first_event.get("type")
        pending_input: dict[str, Any] | None = None
        if first_type == "session.init":
            payload = first_event.get("payload")
            if not isinstance(payload, dict):
                await _send_session_error(
                    websocket,
                    "invalid_session_init",
                    "Expected session.init with an object payload",
                    1008,
                )
                return
            init_payload = _normalize_init_payload(payload, websocket.query_params)
        elif first_type == "input.append":
            input_payload = first_event.get("input")
            if not isinstance(input_payload, dict):
                await _send_session_error(
                    websocket,
                    "invalid_session_init",
                    "Expected input.append with an object input",
                    1008,
                )
                return
            init_payload = {"mode": "full_duplex"}
            pending_input = input_payload
        else:
            await _send_session_error(
                websocket,
                "invalid_session_init",
                f"Expected session.init or input.append, got: {first_type}",
                1008,
            )
            return

        try:
            backend = await websockets.connect(
                _backend_ws_url(config.backend_server_url),
                max_size=None,
                open_timeout=30,
                ping_interval=None,
                close_timeout=BACKEND_WS_CLOSE_TIMEOUT_S,
            )
        except Exception as exc:
            logger.warning("backend connection failed: %s", exc)
            await _send_session_error(
                websocket, "backend_unavailable", f"Backend unavailable: {exc}", 1011
            )
            return

        try:
            session_id, terminal = await _initialize_backend(backend, init_payload, websocket)
        except WebSocketDisconnect:
            raise
        except (ConnectionClosed, json.JSONDecodeError, ValueError, RuntimeError) as exc:
            logger.warning("backend initialization failed: %s", exc)
            await _send_session_error(
                websocket,
                "backend_unavailable",
                f"Backend initialization failed: {exc}",
                1011,
            )
            return

        if terminal:
            return
        if pending_input is not None:
            await backend.send(json.dumps({"type": "input.append", "input": pending_input}))

        bridge = Bridge(
            websocket,
            backend,
            backend_http_base=_backend_http_base(config.backend_server_url),
            session_id=session_id,
            on_closing=state.mark_closing,
        )
        await bridge.run()
    except WebSocketDisconnect:
        pass
    except ConnectionClosed:
        pass
    finally:
        state.mark_closing()
        if backend is not None and (bridge is None or not bridge.backend_closed):
            await asyncio.gather(
                _request_backend_close(
                    _backend_http_base(config.backend_server_url),
                    session_id,
                    "init_aborted",
                ),
                _close_backend_ws(backend),
            )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Minimal worker bridging MiniCPM-o protocol to llama.cpp-omni")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=22465)
    parser.add_argument(
        "--backend-server-url",
        "--backend-url",
        dest="backend_server_url",
        default="http://127.0.0.1:19095",
    )
    parser.add_argument("--gateway-url", default="")
    parser.add_argument("--worker-id", default="")
    parser.add_argument("--model-id", default=DEFAULT_MODEL_ID)
    parser.add_argument("--gpu-group", default="local")
    parser.add_argument("--log-level", default="info")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    logging.basicConfig(level=getattr(logging, args.log_level.upper(), logging.INFO))
    config = WorkerConfig(
        host=args.host,
        port=args.port,
        backend_server_url=args.backend_server_url,
        gateway_url=args.gateway_url,
        worker_id=args.worker_id or f"cpp-{args.port}",
        model_id=args.model_id,
        gpu_group=args.gpu_group,
        log_level=args.log_level,
    )
    uvicorn.run(create_app(config), host=config.host, port=config.port, log_level=config.log_level)


if __name__ == "__main__":
    main()
