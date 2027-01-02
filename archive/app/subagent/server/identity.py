"""Anonymous browser identity; the cookie authorizes access, client_id associates it."""
import hashlib
import os
import re
import secrets
import sqlite3
from pathlib import Path
from fastapi import HTTPException, Request, Response

COOKIE = "jemio_subagent_owner"

def connection():
    root = Path(os.environ["SUBAGENT_STATE_DIR"])
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = root / "identities.sqlite3"
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE IF NOT EXISTS identities (client_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, workspace_id TEXT NOT NULL UNIQUE)")
    path.chmod(0o600)
    return db

def identity(request: Request, response: Response = None, *, create=False):
    client = request.headers.get("x-client-id", "")
    if not re.fullmatch(r"c_[A-Za-z0-9_-]{8,100}", client):
        raise HTTPException(400, "缺少有效 client ID")
    token = request.cookies.get(COOKIE, "")
    digest = hashlib.sha256(token.encode()).hexdigest()
    with connection() as db:
        row = db.execute("SELECT token_hash, workspace_id FROM identities WHERE client_id=?", (client,)).fetchone()
        if row:
            if not secrets.compare_digest(row[0], digest):
                raise HTTPException(403, "工作区凭据不匹配，请使用原浏览器或清除本页 client ID 后重试")
            workspace = row[1]
        elif create:
            # Reuse the browser capability across tabs; each client still owns its own workspace.
            token = token or secrets.token_urlsafe(32)
            workspace = "pg_" + secrets.token_hex(16)
            db.execute("INSERT INTO identities VALUES (?, ?, ?)", (client, hashlib.sha256(token.encode()).hexdigest(), workspace))
        else:
            raise HTTPException(401, "请先打开工作区")
    if create:
        response.set_cookie(COOKIE, token, httponly=True, secure=request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https", samesite="lax", max_age=31536000,
            path="/")
    return workspace

def require_owner(request: Request):
    workspace = identity(request)
    requested = request.path_params.get("workspace_id")
    if requested and requested != workspace:
        raise HTTPException(404, "工作区不存在")
    return workspace
