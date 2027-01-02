"""board 场景：display_object_on_board 工具 → 搜图 → 每页六格的画板卡片。"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any
import os

from fastapi import APIRouter, Body, HTTPException

from board.server.defaults import board_defaults
from gallery import StaticMount, scene

LIVE_IMAGE_REL = "tools/display_object_on_board/live_image_downloads"
LIVE_IMAGE_DIR = Path(os.environ.get("BOARD_IMAGE_DOWNLOAD_DIR", "/tmp/o5web-demo-board-live-image-downloads"))

router = APIRouter()


@scene(
    scene_id="board",
    title="MiniCPM-o · FC Board",
    router=router,
    extra_mounts=(StaticMount(path=LIVE_IMAGE_REL, create=True, directory=str(LIVE_IMAGE_DIR)),),
)
class BoardScene:
    """defaults 来自场景预设；通用字段由场景服务合并。"""

    def defaults(self) -> dict[str, Any]:
        return board_defaults()


_SERVICE = None


def _service():
    global _SERVICE
    if _SERVICE is None:
        from board.server.tools.display_object_on_board.service import DisplayObjectOnBoardService

        _SERVICE = DisplayObjectOnBoardService(download_dir=LIVE_IMAGE_DIR)
    return _SERVICE


@router.post("/tools/display_object_on_board")
async def display_object_on_board(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    """浏览器旁路执行画板工具：模型只发 tool_call，浏览器调本接口拿结果再经 WS 回灌。"""

    query = str(payload.get("name") or payload.get("query") or "").strip()
    if not query:
        raise HTTPException(status_code=400, detail="display_object_on_board requires name/query")
    tool_call_id = payload.get("tool_call_id")

    from board.server.tools.display_object_on_board.service import board_image_result_from_tool_result

    result = await asyncio.to_thread(_service().search, query)
    image = board_image_result_from_tool_result(result, tool_call_id=str(tool_call_id or query))
    return {
        "query": result.query,
        "image": image.model_dump(),
        "error": result.error,
        "tool_response_content": result.tool_response_content,
    }
