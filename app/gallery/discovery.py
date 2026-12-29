"""扫描仓库根目录下的 ``<场景>/server/`` 并 import，触发各场景的 ``@scene`` 注册。"""

from __future__ import annotations

import importlib
import logging
import os
from pathlib import Path

logger = logging.getLogger("gallery")

ROOT = Path(__file__).resolve().parent.parent


def _env_set(name: str) -> set[str]:
    return {item.strip() for item in os.environ.get(name, "").split(",") if item.strip()}


def discover_scenes(root: Path = ROOT) -> list[str]:
    """import 每个带 ``server/__init__.py`` 的场景目录，返回成功的模块名。

    单个场景 import 失败只记日志并跳过：一个坏场景不能让整个服务起不来。
    运维开关：``GALLERY_SCENES``（白名单）/ ``GALLERY_SCENES_DISABLED``（黑名单），逗号分隔。
    """

    allow, deny = _env_set("GALLERY_SCENES"), _env_set("GALLERY_SCENES_DISABLED")
    imported: list[str] = []
    for path in sorted(root.iterdir()):
        if not (path / "server" / "__init__.py").is_file() or path.name.startswith(("_", ".")):
            continue
        if (allow and path.name not in allow) or path.name in deny:
            logger.info("[gallery] 场景 %s 被环境变量禁用，跳过", path.name)
            continue
        name = f"{path.name}.server"
        try:
            importlib.import_module(name)
        except Exception:  # noqa: BLE001
            logger.exception("[gallery] 场景 %s 导入失败，已跳过", name)
            continue
        imported.append(name)
    logger.info("[gallery] 发现 %d 个场景: %s", len(imported), ", ".join(imported) or "(none)")
    return imported
