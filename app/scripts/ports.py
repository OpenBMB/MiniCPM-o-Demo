#!/usr/bin/env python3
"""Select distinct page and Gallery ports, advancing past occupied ports."""

import errno
import socket
import sys
from contextlib import ExitStack


def parse_port(value: str) -> int:
    try:
        port = int(value)
    except ValueError:
        raise ValueError(f'端口必须是 1–65535 之间的整数：{value}') from None
    if not 1 <= port <= 65535:
        raise ValueError(f'端口必须在 1–65535 之间：{value}')
    return port


def select_ports(page: str, gallery: str) -> tuple[int, int]:
    requested = [parse_port(page), parse_port(gallery)]
    selected = []
    # Hold both listeners until selection completes, so they cannot share a port.
    with ExitStack() as stack:
        for label, first in zip(('页面', '场景服务'), requested):
            for port in range(first, 65536):
                if port in selected:
                    continue
                # macOS（BSD）在开了 SO_REUSEADDR 时，即使已有服务监听 127.0.0.1:port，
                # 绑定 0.0.0.0:port 仍会成功，占用就漏检了。所以先单独试一下 127.0.0.1。
                probe = socket.socket()
                try:
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    probe.bind(('127.0.0.1', port))
                    probe.listen(1)
                    probe.close()
                    probe = socket.socket()
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    probe.bind(('0.0.0.0', port))
                    probe.listen(1)
                except OSError as exc:
                    probe.close()
                    if exc.errno == errno.EADDRINUSE:
                        continue
                    raise OSError(f'{label}端口 {port} 无法使用：{exc}') from exc
                stack.callback(probe.close)
                selected.append(port)
                if port != first:
                    print(f'{label}端口 {first} 不可用，自动改用 {port}', file=sys.stderr)
                break
            else:
                raise ValueError(f'{label}从 {first} 到 65535 没有可用端口，请调整 PORT / GALLERY_PORT')
    return selected[0], selected[1]


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit('用法: ports.py <页面起始端口> <场景起始端口>')
    try:
        page, gallery = select_ports(*sys.argv[1:])
    except (OSError, ValueError) as exc:
        sys.exit(f'选择启动端口失败：{exc}')
    print(page, gallery)


if __name__ == '__main__':
    main()
