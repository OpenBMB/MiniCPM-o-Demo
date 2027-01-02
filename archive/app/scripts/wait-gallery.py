"""Wait for a child Gallery process to become healthy, without using HTTP proxies."""

import json
import os
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener


def process_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        # A zombie still has a PID, but cannot serve requests.
        stat = Path(f'/proc/{pid}/stat')
        if stat.exists() and stat.read_text().rsplit(') ', 1)[1].startswith('Z'):
            return False
    except (ProcessLookupError, FileNotFoundError):
        return False
    return True


def wait_for_gallery(pid: int, url: str, timeout: float) -> None:
    if timeout <= 0:
        raise ValueError('GALLERY_STARTUP_TIMEOUT 必须大于 0')
    opener = build_opener(ProxyHandler({}))
    deadline = time.monotonic() + timeout
    last_error = '尚未连接'
    while time.monotonic() < deadline:
        if not process_alive(pid):
            raise RuntimeError('场景服务在就绪前已退出')
        try:
            with opener.open(url, timeout=min(1, deadline - time.monotonic())) as response:
                payload = json.load(response)
                if isinstance(payload, dict) and payload.get('status') == 'healthy':
                    return
                last_error = '健康检查响应不符合预期'
        except (OSError, URLError, ValueError) as exc:
            last_error = str(exc)
        time.sleep(min(.1, max(0, deadline - time.monotonic())))
    raise RuntimeError(f'等待场景服务就绪超时（{timeout:g} 秒）：{last_error}')


if __name__ == '__main__':
    try:
        wait_for_gallery(int(sys.argv[1]), sys.argv[2], float(sys.argv[3]))
    except (OSError, ValueError, RuntimeError) as exc:
        sys.exit(str(exc))
