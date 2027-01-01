"""把注册表接到 FastAPI。场景贡献的每条路径都落在 ``/api/demos/`` 或 ``/demos/`` 下。"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, FastAPI
from fastapi.staticfiles import StaticFiles

from gallery.discovery import discover_scenes
from gallery.mcp_tools import router as mcp_router
from gallery.registry import SceneSpec, registry
from gallery.titles import router as titles_router
from gallery.tts import router as tts_router

logger = logging.getLogger("gallery")


def common_defaults() -> dict[str, Any]:
    """所有场景 defaults 共有的字段；各场景的 defaults 在此之上合并。"""

    return {
        "default_quick_setting": os.environ.get("GALLERY_DEFAULT_PRESET") or None,
    }


def install_gallery(app: FastAPI) -> list[SceneSpec]:
    """发现并挂载全部场景，返回已挂载的场景。"""

    discover_scenes()
    specs = registry.all()

    common = APIRouter(prefix="/api/demos")

    @common.get("")
    async def list_scenes() -> dict[str, Any]:
        return {"demos": [{"demo_id": spec.scene_id, "title": spec.title} for spec in specs]}

    app.include_router(common)
    app.include_router(titles_router)
    app.include_router(tts_router)
    if os.environ.get("PLAYGROUND_MCP_STATE_DIR"):
        app.include_router(mcp_router)
    for spec in specs:
        _install_one(app, spec)
    logger.info("[gallery] 已挂载 %d 个场景", len(specs))
    return specs


def _defaults_handler(spec: SceneSpec) -> Callable[[], Any]:
    # 用闭包捕获 spec：写成带默认值的参数会被 FastAPI 当成请求参数。
    async def defaults() -> dict[str, Any]:
        payload = common_defaults()
        if spec.defaults_provider is not None:
            payload.update(spec.defaults_provider())
        return payload

    return defaults


def _install_one(app: FastAPI, spec: SceneSpec) -> None:
    for mount in spec.extra_mounts:
        directory = Path(mount.directory) if mount.directory else spec.package_dir / mount.path
        if mount.create:
            directory.mkdir(parents=True, exist_ok=True)
        if not directory.is_dir():
            logger.warning("[gallery] %s 的静态目录不存在，跳过: %s", spec.scene_id, directory)
            continue
        app.mount(
            spec.mount_url(mount.path),
            StaticFiles(directory=str(directory)),
            name=f"scene_mount_{spec.scene_id}_{mount.path.replace('/', '_')}",
        )

    scene_api = APIRouter(prefix=spec.api_prefix, tags=[f"scene:{spec.scene_id}"])
    scene_api.add_api_route(
        "/defaults", _defaults_handler(spec), methods=["GET"], name=f"scene_defaults_{spec.scene_id}"
    )
    if spec.router is not None:
        scene_api.include_router(spec.router)
    app.include_router(scene_api)
