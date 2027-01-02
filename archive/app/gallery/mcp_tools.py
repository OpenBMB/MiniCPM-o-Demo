"""Browser-owned configurations for approved remote MCP endpoints."""

import json
import os
import secrets
import sqlite3
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

import anyio
import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, SecretStr

router = APIRouter(prefix="/api/demos/_mcp")
COOKIE = "jemio_mcp_owner"
VERSION = "2025-06-18"
MAX_RESPONSE = 512 * 1024


class Settings(BaseModel):
    url: str = Field(max_length=512)
    label: str = Field(min_length=1, max_length=80)
    key: SecretStr = SecretStr("")


class Toggle(BaseModel):
    enabled: bool


class ToolCall(BaseModel):
    name: str = Field(max_length=128)
    arguments: dict


def allowed_urls():
    return [
        url.strip() for url in os.environ.get("PLAYGROUND_MCP_ENDPOINTS", "").split(",")
        if urlsplit(url.strip()).scheme == "https" and urlsplit(url.strip()).hostname
        and not any((urlsplit(url.strip()).query, urlsplit(url.strip()).fragment, urlsplit(url.strip()).username))
    ]


def database():
    state = os.environ.get("PLAYGROUND_MCP_STATE_DIR")
    if not state:
        raise HTTPException(404, "MCP 功能未启用。")
    directory = Path(state)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = directory / "settings.sqlite3"
    path.touch(mode=0o600, exist_ok=True)
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS settings (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, label TEXT NOT NULL, url TEXT NOT NULL,
        key TEXT NOT NULL, enabled INTEGER NOT NULL, tools TEXT NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS preset_overrides (
        owner TEXT NOT NULL, id TEXT NOT NULL, enabled INTEGER NOT NULL, PRIMARY KEY (owner, id)
    )""")
    return db


async def rpc(client, url, headers, method, params, request_id=None):
    body = {"jsonrpc": "2.0", "method": method, "params": params}
    if request_id is not None:
        body["id"] = request_id
    async with client.stream("POST", url, headers=headers, json=body) as response:
        if response.status_code in (401, 403):
            raise HTTPException(400, "MCP 服务拒绝了认证，请检查 Key。")
        response.raise_for_status()
        session_id = response.headers.get("mcp-session-id")
        if request_id is None:
            return None, session_id
        if "text/event-stream" in response.headers.get("content-type", ""):
            size = 0
            data = []
            async for line in response.aiter_lines():
                size += len(line.encode())
                if size > MAX_RESPONSE:
                    break
                if line.startswith("data:"):
                    data.append(line[5:].lstrip())
                if not line and data:
                    message = json.loads("\n".join(data))
                    data.clear()
                    if message.get("id") == request_id:
                        break
            else:
                message = {}
            if size > MAX_RESPONSE:
                raise ValueError("MCP response too large")
        else:
            data = bytearray()
            async for chunk in response.aiter_bytes():
                data.extend(chunk)
                if len(data) > MAX_RESPONSE:
                    raise ValueError("MCP response too large")
            message = json.loads(data)
        if message.get("id") != request_id or not isinstance(message.get("result"), dict):
            raise ValueError("Invalid MCP RPC response")
        return message["result"], session_id


async def remote(url, key, method, params):
    if url not in allowed_urls():
        raise HTTPException(400, "这个 MCP 服务地址未启用。")
    headers = {"Accept": "application/json, text/event-stream"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    try:
        with anyio.fail_after(30):
            async with httpx.AsyncClient(timeout=12, trust_env=False, follow_redirects=False) as client:
                info, session_id = await rpc(client, url, headers, "initialize", {
                    "protocolVersion": VERSION, "capabilities": {},
                    "clientInfo": {"name": "MiniCPM-o 5.5", "version": "1"},
                }, 1)
                version = info.get("protocolVersion")
                if version not in (VERSION, "2025-03-26", "2025-11-25"):
                    raise ValueError("Unsupported MCP protocol version")
                headers["MCP-Protocol-Version"] = version
                if session_id:
                    headers["Mcp-Session-Id"] = session_id
                try:
                    await rpc(client, url, headers, "notifications/initialized", {})
                    result, _ = await rpc(client, url, headers, method, params, 2)
                    if method == "tools/list":
                        tools = result.get("tools", [])
                        cursor = result.get("nextCursor")
                        for request_id in range(3, 8):
                            if not cursor:
                                break
                            result, _ = await rpc(client, url, headers, method, {"cursor": cursor}, request_id)
                            tools.extend(result.get("tools", []))
                            cursor = result.get("nextCursor")
                        return {"tools": tools}
                    return result
                finally:
                    if session_id:
                        with anyio.move_on_after(1):
                            try:
                                await client.delete(url, headers=headers)
                            except httpx.HTTPError:
                                pass
    except (httpx.HTTPError, TimeoutError, ValueError, TypeError, AttributeError) as error:
        raise HTTPException(502, "MCP 服务调用失败，请检查连接或稍后重试。") from error


def public_settings(row):
    return {"id": row["id"], "label": row["label"], "url": row["url"],
            "enabled": bool(row["enabled"]), "tools": json.loads(row["tools"])}


def preset_configs():
    raw = os.environ.get("PLAYGROUND_MCP_PRESETS_JSON")
    if raw:
        payload = json.loads(raw)
    else:
        path = os.environ.get("PLAYGROUND_MCP_PRESETS_FILE")
        if not path:
            return {}
        payload = json.loads(Path(path).read_text())
    return {f"preset-{id_}": config for id_, config in payload.items()}


def preset_enabled(db, owner, config_id):
    row = db.execute("SELECT enabled FROM preset_overrides WHERE owner = ? AND id = ?",
                     (owner, config_id)).fetchone()
    return row is None or bool(row["enabled"])


def tool_definitions(tools):
    return [
        {"name": tool["name"], "description": str(tool.get("description") or "")[:2048],
         "parameters": tool["inputSchema"]}
        for tool in tools[:32]
        if isinstance(tool, dict) and isinstance(tool.get("name"), str)
        and 0 < len(tool["name"]) <= 128 and isinstance(tool.get("inputSchema"), dict)
        and tool["inputSchema"].get("type") == "object"
    ]


def settings_for(owner, request, response):
    response.headers["Cache-Control"] = "no-store"
    active = {f"preset-{id_}" for id_ in request.query_params.getlist("preset")}
    managed = preset_configs() if active else {}
    with closing(database()) as db:
        rows = db.execute(
            "SELECT * FROM settings WHERE owner = ? ORDER BY rowid", (owner,)
        ).fetchall()
        entries = [
            {"id": id_, "label": config["label"], "url": config["url"], "managed": True,
             "enabled": preset_enabled(db, owner, id_), "tools": tool_definitions(config["tools"])}
            for id_, config in managed.items() if id_ in active
        ]
    entries.extend(public_settings(row) for row in rows)
    return {"endpoints": allowed_urls(), "settings": entries}


def remember_owner(request, response, owner):
    response.set_cookie(COOKIE, owner, httponly=True, samesite="strict",
                        secure=os.environ.get("PLAYGROUND_MCP_SECURE_COOKIE") == "1" or request.url.scheme == "https",
                        path="/", max_age=30 * 86400)


@router.get("")
async def list_settings(request: Request, response: Response):
    return settings_for(request.cookies.get(COOKIE, ""), request, response)


@router.post("")
async def add_settings(settings: Settings, request: Request, response: Response):
    owner = request.cookies.get(COOKIE) or secrets.token_urlsafe(32)
    key = settings.key.get_secret_value().strip()
    if len(key) > 2048 or any(not 32 < ord(char) < 127 for char in key):
        raise HTTPException(400, "MCP Key 格式无效。")
    url = settings.url.strip()
    label = settings.label.strip()
    if not label:
        raise HTTPException(400, "请填写 MCP 名称。")
    with closing(database()) as db:
        count = db.execute("SELECT COUNT(*) FROM settings WHERE owner = ?", (owner,)).fetchone()[0]
        if count >= 8:
            raise HTTPException(400, "每个浏览器最多配置 8 个 MCP 服务。")
    result = await remote(url, key, "tools/list", {})
    tools = tool_definitions(result.get("tools", []))
    if not tools:
        raise HTTPException(400, "MCP 服务没有可加入会话的工具。")
    with closing(database()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        count = db.execute("SELECT COUNT(*) FROM settings WHERE owner = ?", (owner,)).fetchone()[0]
        if count >= 8:
            raise HTTPException(400, "每个浏览器最多配置 8 个 MCP 服务。")
        db.execute("INSERT INTO settings VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (secrets.token_hex(12), owner, label, url, key, 1, json.dumps(tools)))
    remember_owner(request, response, owner)
    return settings_for(owner, request, response)


@router.patch("/{config_id}")
async def set_enabled(config_id: str, toggle: Toggle, request: Request, response: Response):
    owner = request.cookies.get(COOKIE, "")
    if config_id.startswith("preset-"):
        if config_id not in preset_configs():
            raise HTTPException(404, "MCP 配置不存在。")
        owner = owner or secrets.token_urlsafe(32)
        with closing(database()) as db, db:
            db.execute("INSERT OR REPLACE INTO preset_overrides VALUES (?, ?, ?)",
                       (owner, config_id, toggle.enabled))
        remember_owner(request, response, owner)
    else:
        with closing(database()) as db, db:
            if not db.execute("UPDATE settings SET enabled = ? WHERE id = ? AND owner = ?",
                              (toggle.enabled, config_id, owner)).rowcount:
                raise HTTPException(404, "MCP 配置不存在。")
    return settings_for(owner, request, response)


@router.delete("/{config_id}")
async def remove_settings(config_id: str, request: Request, response: Response):
    with closing(database()) as db, db:
        if not db.execute("DELETE FROM settings WHERE id = ? AND owner = ?",
                          (config_id, request.cookies.get(COOKIE, ""))).rowcount:
            raise HTTPException(404, "MCP 配置不存在。")
    return await list_settings(request, response)


@router.post("/{config_id}/call")
async def run_tool(config_id: str, call: ToolCall, request: Request):
    owner = request.cookies.get(COOKIE, "")
    record = None
    with closing(database()) as db:
        if config_id.startswith("preset-"):
            config = preset_configs().get(config_id)
            if config and preset_enabled(db, owner, config_id):
                record = config
                tools = tool_definitions(config["tools"])
        else:
            row = db.execute("SELECT * FROM settings WHERE id = ? AND owner = ? AND enabled = 1",
                             (config_id, owner)).fetchone()
            if row is not None:
                record = row
                tools = json.loads(row["tools"])
    if record is None or call.name not in {tool["name"] for tool in tools}:
        raise HTTPException(404, "这个 MCP 工具未启用。")
    result = await remote(record["url"], record["key"], "tools/call",
                          {"name": call.name, "arguments": call.arguments})
    content = result.get("structuredContent")
    if content is not None:
        text = json.dumps(content, ensure_ascii=False)
    else:
        text = "\n".join(item["text"] for item in result.get("content", [])
                         if isinstance(item, dict) and isinstance(item.get("text"), str))
    if len(text) > 16000:
        text = text[:16000] + "\n[结果已截断]"
    return {"content": text or "MCP 工具没有返回可读内容。", "isError": bool(result.get("isError"))}
