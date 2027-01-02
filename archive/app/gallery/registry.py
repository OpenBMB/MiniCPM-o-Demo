"""场景注册表。每个场景只做一件事：用 ``@scene`` 装饰自己的类。

本文件里不出现任何具体场景的名字：加一个场景不改共享文件。
"""

from __future__ import annotations

import inspect
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Sequence

from fastapi import APIRouter


@dataclass(frozen=True)
class StaticMount:
    """场景想额外暴露的静态目录（相对 ``<场景>/server/``），URL 为 ``/demos/<id>/<path>``。"""

    path: str
    create: bool = False
    directory: str | None = None
    """实际磁盘目录；缺省时使用 ``<场景>/server/<path>``。"""
    """目录不存在时是否创建：下载缓存目录首次启动时还不存在。"""


@dataclass(frozen=True)
class SceneSpec:
    scene_id: str
    """必须等于场景目录名，也等于前端的场景 id。"""

    title: str
    router: APIRouter | None = None
    """场景自己的接口（含工具执行），挂到 ``/api/demos/<id>``。"""

    extra_mounts: Sequence[StaticMount] = ()

    # 以下由注册时回填
    package_dir: Path = field(default=Path("."))
    defaults_provider: Callable[[], dict[str, Any]] | None = None

    @property
    def api_prefix(self) -> str:
        return f"/api/demos/{self.scene_id}"

    def mount_url(self, relative: str) -> str:
        return f"/demos/{self.scene_id}/{relative.strip('/')}"


class SceneRegistry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._specs: dict[str, SceneSpec] = {}

    def add(self, spec: SceneSpec) -> None:
        with self._lock:
            if spec.scene_id in self._specs:
                raise ValueError(f"场景 id 重复: {spec.scene_id}")
            self._specs[spec.scene_id] = spec

    def all(self) -> list[SceneSpec]:
        with self._lock:
            return sorted(self._specs.values(), key=lambda s: s.scene_id)

    def reset(self) -> None:
        """仅供测试：清空注册表。"""
        with self._lock:
            self._specs.clear()


registry = SceneRegistry()


def scene(**spec_kwargs: Any) -> Callable[[type], type]:
    """把一个场景类注册进场景服务；类上可选的 ``defaults()`` 提供该场景的 defaults。"""

    def decorate(cls: type) -> type:
        package_dir = Path(inspect.getfile(cls)).resolve().parent
        spec = SceneSpec(
            **spec_kwargs,
            package_dir=package_dir,
            defaults_provider=getattr(cls(), "defaults", None),
        )
        if spec.scene_id != package_dir.parent.name:
            raise ValueError(f"scene_id({spec.scene_id}) 必须等于场景目录名({package_dir.parent.name})")
        registry.add(spec)
        return cls

    return decorate
