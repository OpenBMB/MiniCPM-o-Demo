"""Run with: python3 -m unittest discover -s scripts -p 'test_ports.py'."""

import errno
import os
import shutil
import socket
import subprocess
import tempfile
import unittest
from contextlib import ExitStack, redirect_stderr
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from ports import select_ports

ROOT = Path(__file__).resolve().parent.parent


def port_range(stack, count=4):
    """Reserve consecutive real ports; callers release the ones they want free."""
    for _ in range(100):
        sockets = []
        complete = False
        try:
            first = socket.socket()
            sockets.append(first)
            first.bind(('127.0.0.1', 0))
            base = first.getsockname()[1]
            if base + count > 65535:
                continue
            for port in range(base + 1, base + count):
                probe = socket.socket()
                sockets.append(probe)
                probe.bind(('127.0.0.1', port))
            for probe in sockets:
                probe.listen(1)
                stack.callback(probe.close)
            complete = True
            return base, sockets
        except OSError:
            pass
        finally:
            if not complete:
                for probe in sockets:
                    probe.close()
    raise RuntimeError('Could not reserve a consecutive test port range')


class PortTests(unittest.TestCase):
    def test_free_ports_stay_unchanged_and_are_released(self):
        with ExitStack() as stack:
            base, sockets = port_range(stack)
            sockets[0].close()
            sockets[1].close()
            self.assertEqual(select_ports(str(base), str(base + 1)), (base, base + 1))
            for port in (base, base + 1):
                with socket.socket() as probe:
                    probe.bind(('0.0.0.0', port))

    def test_skip_occupied_chain_and_do_not_share_a_port(self):
        with ExitStack() as stack, redirect_stderr(StringIO()) as messages:
            base, sockets = port_range(stack)
            sockets[2].close()
            sockets[3].close()
            self.assertEqual(select_ports(str(base), str(base)), (base + 2, base + 3))
            self.assertIn(f'页面端口 {base}', messages.getvalue())
            self.assertIn(f'场景服务端口 {base}', messages.getvalue())

    def test_reject_invalid_ports_before_opening_sockets(self):
        for value in ('0', '-1', '65536', 'abc', '5.5'):
            with self.subTest(value=value), patch('ports.socket.socket') as create:
                with self.assertRaises(ValueError):
                    select_ports('9529', value)
                create.assert_not_called()

    def test_stop_at_port_range_limit(self):
        with patch('ports.socket.socket') as create:
            create.return_value.bind.side_effect = OSError(errno.EADDRINUSE, 'occupied')
            with self.assertRaisesRegex(ValueError, '65535'):
                select_ports('65535', '10032')
            create.return_value.close.assert_called_once()

    def test_permission_errors_are_reported_instead_of_skipped(self):
        with patch('ports.socket.socket') as create:
            create.return_value.bind.side_effect = PermissionError(errno.EACCES, 'denied')
            with self.assertRaisesRegex(OSError, '页面端口 9529'):
                select_ports('9529', '10032')
            self.assertEqual(create.call_count, 1)

    def test_startup_propagates_chosen_ports_to_proxy(self):
        scenarios = ['ready', 'dependencies', 'crash', 'timeout', 'late-crash']
        for scenario in scenarios:
            with self.subTest(scenario=scenario), tempfile.TemporaryDirectory() as folder, ExitStack() as stack:
                root = Path(folder)
                for directory in ('scripts', 'playground/node_modules/.bin', 'playground/.certs', '.venv/bin', 'bin'):
                    (root / directory).mkdir(parents=True)
                for name in ('serve.sh', 'ports.py', 'prepare-gallery.sh', 'wait-gallery.py'):
                    shutil.copy(ROOT / 'scripts' / name, root / 'scripts' / name)
                (root / 'playground/.certs/cert.pem').touch()
                (root / 'playground/node_modules/.bin/vite').touch(mode=0o755)
                (root / 'fake-gallery.py').write_text('''import os, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
if os.environ['STARTUP_TEST_SCENARIO'] == 'crash':
    print('Simulated Gallery startup crash', flush=True)
    sys.exit(17)
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"status":"starting"}' if os.environ['STARTUP_TEST_SCENARIO'] == 'timeout' else b'{"status":"healthy"}')
        if os.environ['STARTUP_TEST_SCENARIO'] == 'late-crash':
            threading.Timer(.5, lambda: os._exit(17)).start()
    def log_message(self, *args): pass
HTTPServer(('127.0.0.1', int(sys.argv[-1])), Handler).serve_forever()
''')
                stubs = {
                    '.venv/bin/python': '''#!/bin/bash
if [ "$STARTUP_TEST_SCENARIO" = dependencies ]; then
  if [ "$1" = -c ]; then exit 1; fi
  if [ "$3" = --version ]; then exit 0; fi
  echo "Simulated dependency installation failure" >&2
  exit 17
fi
if [ "$1" = -c ]; then exit 0; fi
echo "gallery:$*" >> "$STARTUP_TEST_LOG"
exec python3 "$STARTUP_TEST_SERVER" "$@"
''',
                    'bin/npx': '''#!/bin/bash
if [ "$2" = build ]; then
  for attempt in {1..100}; do
    [[ -f "$STARTUP_TEST_LOG" ]] && break
    sleep 0.01
  done
  exit 0
fi
echo "preview:$*|PORT=$PORT|GALLERY_PORT=$GALLERY_PORT|target=$PLAYGROUND_GALLERY_TARGET" >> "$STARTUP_TEST_LOG"
''',
                    'playground/node_modules/.bin/vite': '''#!/bin/bash
echo "preview:$*|PORT=$PORT|GALLERY_PORT=$GALLERY_PORT|target=$PLAYGROUND_GALLERY_TARGET" >> "$STARTUP_TEST_LOG"
if [ "$STARTUP_TEST_SCENARIO" = late-crash ]; then
  echo "preview-pid=$$" >> "$STARTUP_TEST_LOG"
  exec python3 -c 'import time; time.sleep(60)'
fi
''',
                }
                for name, content in stubs.items():
                    path = root / name
                    path.write_text(content)
                    path.chmod(0o755)
                base, sockets = port_range(stack)
                sockets[2].close()
                sockets[3].close()
                env = {
                    **os.environ,
                    'PATH': f'{root / "bin"}:{os.environ["PATH"]}',
                    'PORT': str(base),
                    'GALLERY_PORT': str(base),
                    'STARTUP_TEST_LOG': str(root / 'calls'),
                    'STARTUP_TEST_SERVER': str(root / 'fake-gallery.py'),
                    'STARTUP_TEST_SCENARIO': scenario,
                    'GALLERY_STARTUP_TIMEOUT': '.4' if scenario == 'timeout' else '3',
                }
                result = subprocess.run(
                    ['bash', str(root / 'scripts/serve.sh'), 'local', 'http://127.0.0.1:9045'],
                    env=env, capture_output=True, text=True, timeout=10,
                )
                calls = (root / 'calls').read_text() if (root / 'calls').exists() else ''
                if scenario != 'ready':
                    self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                    if scenario == 'late-crash':
                        self.assertIn('场景服务已退出', result.stderr)
                        preview_pid = int(next(line.split('=')[1] for line in calls.splitlines() if line.startswith('preview-pid=')))
                        with self.assertRaises(ProcessLookupError):
                            os.kill(preview_pid, 0)
                    else:
                        self.assertNotIn('preview:', calls)
                        reason = {'dependencies': '安装场景服务依赖失败', 'crash': '就绪前已退出', 'timeout': '超时'}[scenario]
                        self.assertIn(reason, result.stderr)
                    continue
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(f'gallery:-m gallery.server --port {base + 3}', calls)
                self.assertIn(f'--port {base + 2}', calls)
                self.assertIn(f'target=http://127.0.0.1:{base + 3}', calls)
                self.assertIn(f'PORT={base + 2}|GALLERY_PORT={base + 3}', calls)

    def test_environment_creation_failure_stops_installation(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'scripts').mkdir()
            (root / 'bin').mkdir()
            shutil.copy(ROOT / 'scripts/prepare-gallery.sh', root / 'scripts/prepare-gallery.sh')
            python = root / 'bin/python3'
            python.write_text('#!/bin/bash\necho "$*" > "$INSTALL_LOG"\nexit 17\n')
            python.chmod(0o755)
            result = subprocess.run(
                ['bash', str(root / 'scripts/prepare-gallery.sh')],
                env={**os.environ, 'PATH': f'{root / "bin"}:{os.environ["PATH"]}', 'INSTALL_LOG': str(root / 'calls')},
                capture_output=True, text=True, timeout=5,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('创建场景服务虚拟环境失败', result.stderr)
            self.assertEqual((root / 'calls').read_text().strip(), f'-m venv --without-pip {root / ".venv"}')

    def test_missing_venv_pip_installs_only_into_explicit_target(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for directory in ('scripts', 'bin', '.venv/bin'):
                (root / directory).mkdir(parents=True)
            shutil.copy(ROOT / 'scripts/prepare-gallery.sh', root / 'scripts/prepare-gallery.sh')
            target = root / '.venv/bin/python'
            target.write_text('''#!/bin/bash
if [ "$1" = -c ] && [ -f "$0.ready" ]; then exit 0; fi
exit 1
''')
            target.chmod(0o755)
            python = root / 'bin/python3'
            python.write_text('''#!/bin/bash
if [ "$3" = --version ]; then exit 0; fi
[ "$3" = --python ] && [ "$4" = "$EXPECTED_TARGET" ] || exit 17
echo "$*" > "$INSTALL_LOG"
touch "$4.ready"
''')
            python.chmod(0o755)
            result = subprocess.run(
                ['bash', str(root / 'scripts/prepare-gallery.sh')],
                env={**os.environ, 'PATH': f'{root / "bin"}:{os.environ["PATH"]}', 'EXPECTED_TARGET': str(target), 'INSTALL_LOG': str(root / 'calls')},
                capture_output=True, text=True, timeout=5,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / 'calls').read_text().startswith(f'-m pip --python {target} install '))

    def test_start_entry_passes_mode_port_and_gateway(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'scripts').mkdir()
            shutil.copy(ROOT / 'start.sh', root / 'start.sh')
            serve = root / 'scripts/serve.sh'
            serve.write_text('#!/bin/bash\necho "$1|$2|$PORT"\n')
            serve.chmod(0o755)
            result = subprocess.run(
                ['bash', str(root / 'start.sh'), 'local', '9128', 'wss://example.com/v1/realtime'],
                env={**os.environ, 'PORT': '9530'}, capture_output=True, text=True, timeout=5,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), 'local|wss://example.com/v1/realtime|9128')


if __name__ == '__main__':
    unittest.main()
