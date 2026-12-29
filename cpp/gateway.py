from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import signal
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import uvicorn
import websockets
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from websockets.exceptions import ConnectionClosed


logger = logging.getLogger("minicpmo-cpp-gateway")
DEFAULT_MODEL_ID = "MiniCPM-o-5.5"


def _error_payload(code: str, message: str) -> dict[str, Any]:
    return {
        "type": "error",
        "error": {"code": code, "message": message, "type": "server_error"},
    }


def _normalize_worker_endpoint(raw: str) -> str:
    text = raw.strip()
    if not text:
        raise ValueError("endpoint is required")
    if "://" not in text:
        text = f"ws://{text}"
    parsed = urlsplit(text)
    if parsed.scheme in ("http", "https"):
        scheme = "ws" if parsed.scheme == "http" else "wss"
    elif parsed.scheme in ("ws", "wss"):
        scheme = parsed.scheme
    else:
        raise ValueError(f"unsupported endpoint scheme: {parsed.scheme}")
    if not parsed.netloc:
        raise ValueError("endpoint host is required")
    path = parsed.path.rstrip("/")
    if not path:
        path = "/v1/realtime"
    elif path.endswith("/v1"):
        path += "/realtime"
    elif not path.endswith("/v1/realtime"):
        path += "/v1/realtime"
    return urlunsplit((scheme, parsed.netloc, path, "", ""))


def _with_query(url: str, query: str) -> str:
    if not query:
        return url
    parsed = urlsplit(url)
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, query, ""))


async def _accept_websocket(websocket: WebSocket) -> None:
    requested = websocket.scope.get("subprotocols") or []
    subprotocol = "map.realtime" if "map.realtime" in requested else None
    await websocket.accept(subprotocol=subprotocol)


@dataclass
class WorkerRecord:
    worker_id: str
    endpoint: str
    model_id: str = DEFAULT_MODEL_ID
    gpu_group: str = ""
    labels: dict[str, Any] = field(default_factory=dict)
    model_info: dict[str, Any] = field(default_factory=dict)
    capabilities: list[str] = field(default_factory=list)


class WorkerPool:
    def __init__(self, model_id: str = DEFAULT_MODEL_ID) -> None:
        self.model_id = model_id
        self._workers: dict[str, WorkerRecord] = {}
        self._busy: set[str] = set()
        self._lock = asyncio.Lock()

    async def register(self, worker_id: str, body: dict[str, Any]) -> WorkerRecord:
        endpoint = _normalize_worker_endpoint(str(body.get("endpoint") or ""))
        record = WorkerRecord(
            worker_id=worker_id,
            endpoint=endpoint,
            model_id=str(body.get("model_id") or self.model_id),
            gpu_group=str(body.get("gpu_group") or ""),
            labels=body.get("labels") if isinstance(body.get("labels"), dict) else {},
            model_info=body.get("model_info") if isinstance(body.get("model_info"), dict) else {},
            capabilities=body.get("capabilities")
            if isinstance(body.get("capabilities"), list)
            else [],
        )
        async with self._lock:
            self._workers[worker_id] = record
        return record

    async def remove(self, worker_id: str) -> None:
        async with self._lock:
            self._workers.pop(worker_id, None)
            self._busy.discard(worker_id)

    async def reserve(self, exclude: set[str] | None = None) -> WorkerRecord | None:
        async with self._lock:
            for worker_id, record in self._workers.items():
                if worker_id in self._busy or (exclude and worker_id in exclude):
                    continue
                self._busy.add(worker_id)
                return record
        return None

    async def release(self, worker_id: str, remove: bool = False) -> None:
        async with self._lock:
            self._busy.discard(worker_id)
            if remove:
                self._workers.pop(worker_id, None)

    async def snapshot(self) -> tuple[list[WorkerRecord], set[str]]:
        async with self._lock:
            return list(self._workers.values()), set(self._busy)


def _register_internal_routes(app: FastAPI, pool: WorkerPool) -> None:
    @app.put("/internal/workers/{worker_id}")
    async def register_worker(worker_id: str, request: Request) -> dict[str, Any]:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"invalid JSON: {exc}") from exc
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="request body must be a JSON object")
        try:
            record = await pool.register(worker_id, body)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "worker_id": worker_id, "endpoint": record.endpoint}

    @app.delete("/internal/workers/{worker_id}")
    async def unregister_worker(worker_id: str) -> dict[str, Any]:
        await pool.remove(worker_id)
        return {"ok": True, "worker_id": worker_id}


def _register_public_routes(app: FastAPI, pool: WorkerPool) -> None:
    @app.get("/health")
    async def health() -> dict[str, Any]:
        workers, busy = await pool.snapshot()
        return {
            "status": "healthy",
            "workers": len(workers),
            "available_workers": sum(1 for worker in workers if worker.worker_id not in busy),
        }

    @app.get("/v1/models")
    async def models() -> dict[str, Any]:
        return {
            "object": "list",
            "data": [
                {
                    "id": pool.model_id,
                    "object": "model",
                    "owned_by": "openbmb",
                    "capabilities": {
                        "modes": ["audio", "omni"],
                        "request_types": ["audio_duplex", "omni_duplex"],
                    },
                }
            ],
        }

    @app.get("/v1/info")
    async def info() -> dict[str, Any]:
        workers, busy = await pool.snapshot()
        available = sum(1 for worker in workers if worker.worker_id not in busy)
        return {
            "protocol_version": "5",
            "available_workers": available,
            "queue_length": 0,
            "workers": [
                {
                    "id": worker.worker_id,
                    "worker_id": worker.worker_id,
                    "endpoint": worker.endpoint,
                    "model_id": worker.model_id,
                    "gpu_group": worker.gpu_group,
                    "labels": worker.labels,
                    "capabilities": worker.capabilities,
                    "status": "busy" if worker.worker_id in busy else "idle",
                }
                for worker in workers
            ],
            "models": [
                {
                    "model": {
                        "profile_id": pool.model_id,
                        "name": pool.model_id,
                        "model_family": "o5.5",
                        "input_modes": ["audio", "omni"],
                    },
                    "workers": len(workers),
                    "available": available,
                }
            ],
            "realtime_paths": {
                "audio": f"/v1/realtime?mode=audio&model={pool.model_id}",
                "omni": f"/v1/realtime?mode=omni&model={pool.model_id}",
            },
        }

    @app.websocket("/v1/realtime")
    async def realtime(websocket: WebSocket) -> None:
        await _accept_websocket(websocket)
        tried: set[str] = set()
        worker: WorkerRecord | None = None
        upstream = None
        while upstream is None:
            worker = await pool.reserve(exclude=tried)
            if worker is None:
                break
            tried.add(worker.worker_id)
            url = _with_query(worker.endpoint, websocket.url.query)
            try:
                upstream = await websockets.connect(
                    url,
                    subprotocols=["map.realtime"],
                    max_size=None,
                    open_timeout=15,
                    ping_interval=None,
                )
            except Exception as exc:
                logger.warning("worker %s connection failed: %s", worker.worker_id, exc)
                await pool.release(worker.worker_id, remove=True)
                worker = None

        if worker is None or upstream is None:
            with contextlib.suppress(Exception):
                await websocket.send_json(_error_payload("server_busy", "No worker available"))
                await websocket.close(code=1013)
            return

        try:
            await _relay(websocket, upstream)
        finally:
            await pool.release(worker.worker_id)


async def _relay(client: WebSocket, upstream) -> None:
    async def client_to_worker() -> None:
        while True:
            message = await client.receive()
            if message["type"] == "websocket.disconnect":
                return
            text = message.get("text")
            if text is not None:
                await upstream.send(text)
                continue
            binary = message.get("bytes")
            if binary is not None:
                await upstream.send(binary)

    async def worker_to_client() -> None:
        async for message in upstream:
            if isinstance(message, str):
                await client.send_text(message)
            else:
                await client.send_bytes(message)

    tasks = [
        asyncio.create_task(client_to_worker()),
        asyncio.create_task(worker_to_client()),
    ]
    try:
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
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
                logger.debug("relay finished with error: %s", exc)
    finally:
        with contextlib.suppress(Exception):
            await upstream.close()
        with contextlib.suppress(Exception):
            await client.close()


def _create_app(pool: WorkerPool, include_internal: bool) -> FastAPI:
    app = FastAPI()
    _register_public_routes(app, pool)
    if include_internal:
        _register_internal_routes(app, pool)
    return app


class _QuietServer(uvicorn.Server):
    @contextlib.contextmanager
    def capture_signals(self):
        yield


async def _run_servers(configs: list[uvicorn.Config]) -> None:
    servers = [_QuietServer(config) for config in configs]
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    handled_signals: list[signal.Signals] = []
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
            handled_signals.append(sig)
        except (NotImplementedError, RuntimeError):
            pass

    tasks = [asyncio.create_task(server.serve()) for server in servers]
    stop_task = asyncio.create_task(stop.wait())
    results: list[Any] = []
    try:
        await asyncio.wait([*tasks, stop_task], return_when=asyncio.FIRST_COMPLETED)
    finally:
        stop_task.cancel()
        for server in servers:
            server.should_exit = True
        results = await asyncio.gather(*tasks, return_exceptions=True)
        for sig in handled_signals:
            loop.remove_signal_handler(sig)

    for result in results:
        if isinstance(result, SystemExit):
            raise result
        if isinstance(result, BaseException) and not isinstance(result, asyncio.CancelledError):
            raise result


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Minimal gateway for a local MiniCPM-o C++ worker")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8066)
    parser.add_argument("--internal-host", default=None)
    parser.add_argument("--internal-port", type=int, default=None)
    parser.add_argument("--http", action="store_true", help="accepted for compatibility")
    parser.add_argument("--model-id", default=DEFAULT_MODEL_ID)
    parser.add_argument("--worker", action="append", default=[], help="initial worker endpoint")
    parser.add_argument("--log-level", default="info")
    return parser.parse_args(argv)


async def main_async(args: argparse.Namespace) -> None:
    pool = WorkerPool(model_id=args.model_id)
    for index, endpoint in enumerate(args.worker):
        try:
            await pool.register(f"worker-{index + 1}", {"endpoint": endpoint, "model_id": args.model_id})
        except ValueError as exc:
            raise SystemExit(f"invalid --worker {endpoint!r}: {exc}") from exc

    internal_host = args.internal_host or args.host
    internal_port = args.internal_port if args.internal_port is not None else args.port
    if internal_port == args.port:
        app = _create_app(pool, include_internal=True)
        configs = [uvicorn.Config(app, host=args.host, port=args.port, log_level=args.log_level)]
    else:
        public_app = _create_app(pool, include_internal=False)
        internal_app = _create_app(pool, include_internal=True)
        configs = [
            uvicorn.Config(public_app, host=args.host, port=args.port, log_level=args.log_level),
            uvicorn.Config(
                internal_app,
                host=internal_host,
                port=internal_port,
                log_level=args.log_level,
            ),
        ]
    await _run_servers(configs)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    logging.basicConfig(level=getattr(logging, args.log_level.upper(), logging.INFO))
    asyncio.run(main_async(args))


if __name__ == "__main__":
    main()
