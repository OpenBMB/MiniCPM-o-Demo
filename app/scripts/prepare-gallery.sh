#!/bin/bash
# Prepare dependencies only in this checkout's virtual environment.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PY=$ROOT/.venv/bin/python
IMPORTS='import fastapi, uvicorn, httpx, pydantic'

if "$PY" -c "$IMPORTS" 2>/dev/null; then
  exit 0
fi

echo "准备场景服务依赖（$ROOT/.venv）…"
# Some system Python installs have no ensurepip; create the environment without it.
if [ ! -x "$PY" ]; then
  if ! python3 -m venv --without-pip "$ROOT/.venv"; then
    echo "创建场景服务虚拟环境失败，已停止启动。请检查 python3-venv 是否可用。" >&2
    exit 1
  fi
fi

if "$PY" -m pip --version >/dev/null 2>&1; then
  INSTALL=("$PY" -m pip)
elif python3 -m pip --version >/dev/null 2>&1; then
  # The install target is explicitly the checkout venv, never the system Python.
  INSTALL=(python3 -m pip --python "$PY")
else
  echo "场景服务环境缺少 pip，系统 Python 也没有 pip。请安装 python3-pip 后重试；已停止启动。" >&2
  exit 1
fi

if ! "${INSTALL[@]}" install -q --timeout 15 --retries 1 pip -r "$ROOT/gallery/requirements.txt"; then
  echo "安装场景服务依赖失败，已停止启动。可在当前仓库运行 scripts/prepare-gallery.sh 重试。" >&2
  exit 1
fi
if ! "$PY" -c "$IMPORTS"; then
  echo "场景服务依赖检查失败，已停止启动。" >&2
  exit 1
fi
