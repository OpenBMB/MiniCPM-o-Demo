"""场景服务：各 FC 场景的后端（预设、工具执行）挂在同一个进程里。

加一个场景 = 在 ``<场景>/server/`` 建一个包，用 ``@scene`` 装饰器注册，不改本包。
页面由 playground 提供，本服务只提供接口，全部落在 ``/api/demos/`` 与 ``/demos/`` 下。
"""

from gallery.registry import SceneSpec, StaticMount, registry, scene

__all__ = ["SceneSpec", "StaticMount", "registry", "scene"]
