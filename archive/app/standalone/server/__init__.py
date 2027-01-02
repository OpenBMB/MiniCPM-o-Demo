"""standalone 场景：文本作为 ``input.standalone_event`` 注入，预设正文取自场景预设。"""

from gallery import scene
from standalone.server.presets import standalone_presets


@scene(
    scene_id="standalone",
    title="MiniCPM-o · Standalone Event",
)
class StandaloneScene:
    """没有工具接口；仅提供预设任务正文。"""

    def defaults(self):
        return {"standalone_presets": standalone_presets()}
