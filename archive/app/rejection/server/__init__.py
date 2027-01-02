"""rejection 场景：think 里识别到的说话人建卡 / 高亮。preset 全在前端，后端只给通用 defaults。"""

from gallery import scene


@scene(
    scene_id="rejection",
    title="MiniCPM-o · Rejection",
)
class RejectionScene:
    """纯前端场景：没有工具接口，也没有自己的 defaults。"""
