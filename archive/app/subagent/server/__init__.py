"""subagent 场景：场景预设 + 在 E2B Sandbox 内执行 Claude Code。

模型 tool_call 由浏览器 POST 到本场景；后端创建或复用一个 E2B Sandbox，把用户上传文件写入
远端工作区，再将 Claude Code 的进度和结果轮询回浏览器。宿主机只运行场景 API，不执行用户任务。

必需部署配置：``E2B_API_KEY``、``E2B_DOMAIN``、``SUBAGENT_E2B_TEMPLATE``、
``SUBAGENT_CLAUDE_SETTINGS``。缺任意一个时 SubAgent 场景关闭并返回 503，其余场景不受影响。
"""

from __future__ import annotations

import base64
import re
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response

from subagent.server.identity import identity, require_owner
from gallery import scene
from subagent.server.claude_runner import HANDLED_TOOLS, missing_config, runner
from subagent.server.presets import subagent_presets


def require_configured() -> None:
    """本场景全部接口的前置检查：部署配置不齐就拒绝，不回退到宿主机 CLI。"""

    missing = missing_config()
    if missing:
        raise HTTPException(status_code=503, detail=f"subagent 未配置 {' / '.join(missing)}，已禁用")


router = APIRouter(dependencies=[Depends(require_configured)])

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
SAFE_NAME_RE = re.compile(r"^[^/\\\x00]{1,200}$")


@scene(
    scene_id="subagent",
    title="MiniCPM-o · Subagent（E2B 隔离执行）",
    router=router,
)
class SubagentScene:
    """defaults 提供各 preset 的 system；通用字段由场景服务合并。"""

    def defaults(self) -> dict[str, Any]:
        return {"subagent_presets": subagent_presets(), "subagent_handled_tools": list(HANDLED_TOOLS)}


@router.post("/identity")
async def open_identity(request: Request, response: Response):
    workspace = identity(request, response, create=True)
    return {"workspace_id": workspace, "path": runner._workspace_path(workspace)}


@router.post("/workspaces/{workspace_id}", dependencies=[Depends(require_owner)])
async def open_workspace(workspace_id: str) -> dict[str, Any]:
    """会话开始时由前端调用：创建隔离 Sandbox，返回其远端工作区路径。"""

    try:
        ws = await runner.open_workspace(workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"workspace_id": ws.workspace_id, "path": ws.path}


@router.delete("/workspaces/{workspace_id}", dependencies=[Depends(require_owner)])
async def close_workspace(workspace_id: str) -> dict[str, Any]:
    """Destroy the conversation's Sandbox; safe to call repeatedly."""

    try:
        killed = await runner.close_workspace(workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"workspace_id": workspace_id, "closed": True, "sandbox_killed": killed}


@router.get("/workspaces/{workspace_id}/files", dependencies=[Depends(require_owner)])
async def list_files(workspace_id: str) -> dict[str, Any]:
    try:
        files = await runner.list_files(workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    ws = runner.workspace(workspace_id)
    return {"path": ws.path, "files": files}


@router.post("/workspaces/{workspace_id}/files", dependencies=[Depends(require_owner)])
async def upload_file(workspace_id: str, payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """上传一个文件到 Sandbox 工作区根目录（JSON：name + content_base64）。"""

    name = str(payload.get("name") or "").strip()
    if not SAFE_NAME_RE.match(name) or name in (".", "..") or name.startswith("."):
        raise HTTPException(status_code=400, detail="文件名不合法（不能含路径分隔符、不能以点开头）")
    try:
        data = base64.b64decode(str(payload.get("content_base64") or ""), validate=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="content_base64 不是合法的 base64") from exc
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"文件超过 {MAX_UPLOAD_BYTES // 1024 // 1024} MB")
    try:
        target = await runner.write_file(workspace_id, name, data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"name": name, "size": len(data), "path": target}


@router.post("/tasks")
async def submit_task(payload: dict[str, Any] = Body(...), owner: str = Depends(require_owner)) -> dict[str, Any]:
    """登记一次工具执行；立即返回 task_id，结果经 /tasks/<id>/events 取。"""

    if str(payload.get("workspace_id") or "") != owner:
        raise HTTPException(404, "工作区不存在")
    try:
        task = runner.submit(
            workspace_id=str(payload.get("workspace_id") or ""),
            tool_call_id=str(payload.get("tool_call_id") or ""),
            tool_name=str(payload.get("name") or ""),
            arguments=payload.get("arguments") or {},
            language=str(payload.get("language") or "zh"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"task_id": task.task_id}


@router.get("/tasks/{task_id}/events")
async def task_events(task_id: str, after: int = 0, owner: str = Depends(require_owner)) -> dict[str, Any]:
    task = runner.tasks.get(task_id)
    if task is None or task.workspace_id != owner:
        raise HTTPException(404, "task 不存在")
    try:
        events, done = runner.events_after(task_id, after)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="task 不存在（服务重启后任务表会清空）") from exc
    return {"events": [e.__dict__ for e in events], "done": done}
