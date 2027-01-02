#!/bin/bash
# 页面服务的核心逻辑：选择空闲端口 -> 准备自签证书 -> 启动场景服务 -> 打包页面 -> 启动页面服务。
# 由 start.sh 调用，平时不用直接跑。用法: scripts/serve.sh [local|lan] [模型网关地址]
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT/playground"

PORT=${PORT:-9529}            # 本机服务端口（也可 PORT=xxxx ./start.sh 临时指定）

# 模型网关地址：直接贴部署方给的 ws(s):// 地址（写 http(s)://host:port/e/<端点名> 也行）
# 浏览器不直连网关，由本服务转发（这样页面可以用 https，网关是 ws:// 也没关系）
# 不传时不设置默认网关，用户可以在页面连接设置中填写。
API=${2:-${API:-}}

# 场景服务：FC 场景的预设与工具执行，只在本机监听，由页面服务转发
GALLERY_PORT=${GALLERY_PORT:-10032}

# 搜索工具：serp 或 tavily。start.sh 会先设好；直接跑本脚本时没设就用 serp。
export AGENT_SEARCH_PROVIDER=${AGENT_SEARCH_PROVIDER:-serp}
echo "搜索工具: $AGENT_SEARCH_PROVIDER"

case "${1:-local}" in
  local|lan) ;;
  *) echo "用法: $0 [local|lan] [模型网关地址]"; exit 1 ;;
esac

if [[ ! -x "$ROOT/playground/node_modules/.bin/vite" ]]; then
  echo "请先执行: cd \"$ROOT/playground\" && npm ci" >&2
  exit 1
fi

# PORT / GALLERY_PORT 是起始端口；占用时逐个递增，两个服务不会选中同一个端口。
SELECTED_PORTS=$(python3 "$ROOT/scripts/ports.py" "$PORT" "$GALLERY_PORT")
read -r PORT GALLERY_PORT <<< "$SELECTED_PORTS"
export PORT GALLERY_PORT
echo "本机端口: 页面 ${PORT}，场景服务 ${GALLERY_PORT}"
# 灵感画板场景预设：本机缓存存在时自动使用，避免依赖仓库外的共享数据目录。
if [[ -z "${BOARD_CASE_FOLDER:-}" && -d "$ROOT/.local-data/board-case" ]]; then
  export BOARD_CASE_FOLDER="$ROOT/.local-data/board-case"
fi

# 外部事件场景预设：本机缓存存在时自动使用，避免依赖仓库外的共享数据目录。
if [[ -z "${STANDALONE_DATA_ROOT:-}" && -d "$ROOT/.local-data/standalone-case" ]]; then
  export STANDALONE_DATA_ROOT="$ROOT/.local-data/standalone-case"
fi

# SubAgent 场景预设：本机缓存存在时自动使用，避免依赖仓库外的共享数据目录。
if [[ -z "${SUBAGENT_DATA_ROOT:-}" && -d "$ROOT/.local-data/subagent-case" ]]; then
  export SUBAGENT_DATA_ROOT="$ROOT/.local-data/subagent-case"
fi
if [[ -z "${SUBAGENT_STATE_DIR:-}" ]]; then
  export SUBAGENT_STATE_DIR="$ROOT/.local-data/subagent-state"
fi

# SubAgent 沙箱：可选的仓库外私有配置。
if [[ -f "$ROOT/.local-data/subagent-config/e2b.env" ]]; then
  set -a
  source "$ROOT/.local-data/subagent-config/e2b.env"
  set +a
fi
if [[ -z "${SUBAGENT_CLAUDE_SETTINGS:-}" && -f "$ROOT/.local-data/subagent-config/claude-settings.json" ]]; then
  export SUBAGENT_CLAUDE_SETTINGS="$ROOT/.local-data/subagent-config/claude-settings.json"
fi

# 拆成「网关根地址」和「端点路径」：前者给转发用，后者写进页面当默认地址
if [[ -n "$API" ]]; then
  url=${API%%\?*}; url=${url/#ws:/http:}; url=${url/#wss:/https:}
  url=${url%/}; url=${url%/v1/realtime}; url=${url%/v1}
  [[ $url =~ ^(https?://[^/]+)(.*)$ ]] || { echo "看不懂网关地址: $API"; exit 1; }
  export PLAYGROUND_API_TARGET=${BASH_REMATCH[1]}
  export VITE_PLAYGROUND_DEFAULT_API=${BASH_REMATCH[2]:-/}
  echo "模型网关: $PLAYGROUND_API_TARGET  端点: $VITE_PLAYGROUND_DEFAULT_API"
else
  echo "未指定默认模型网关，可在页面连接设置中填写"
fi

# 麦克风和摄像头只在 https 或 localhost 下可用，所以非本机模式用自签证书开 https
https_on() {
  local ip; ip=$(hostname -I | awk '{print $1}')
  mkdir -p .certs
  [ -f .certs/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -keyout .certs/key.pem -out .certs/cert.pem -subj "/CN=minicpmo-web" \
    -addext "subjectAltName=IP:$ip,IP:127.0.0.1,DNS:localhost" 2>/dev/null
  export PLAYGROUND_HTTPS_CERT=$PWD/.certs/cert.pem PLAYGROUND_HTTPS_KEY=$PWD/.certs/key.pem
}

PIDS=()
cleanup() {
  if ((${#PIDS[@]})); then
    kill "${PIDS[@]}" 2>/dev/null || true
    wait "${PIDS[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

case "${1:-local}" in
  local) HOST=127.0.0.1; echo "本机访问: http://127.0.0.1:$PORT" ;;
  lan)   HOST=0.0.0.0; https_on; echo "内网访问: https://$(hostname -I | awk '{print $1}'):${PORT}（首次打开需在浏览器里信任证书）" ;;
esac

# 安装或校验失败时立即退出，不能让页面代理指向没有启动的场景服务。
PY=$ROOT/.venv/bin/python
bash "$ROOT/scripts/prepare-gallery.sh"
# BSD mktemp（macOS）只替换末尾的 X，随机后缀必须放在文件名结尾，否则重复启动会冲突。
GALLERY_LOG=$(mktemp "${TMPDIR:-/tmp}/minicpmo-gallery.log.XXXXXX")
echo "场景服务日志: $GALLERY_LOG"
(cd "$ROOT" && exec "$PY" -m gallery.server --port "$GALLERY_PORT") > >(tee "$GALLERY_LOG") 2>&1 &
GALLERY_PID=$!
PIDS+=("$GALLERY_PID")
export PLAYGROUND_GALLERY_TARGET=http://127.0.0.1:$GALLERY_PORT
if ! python3 "$ROOT/scripts/wait-gallery.py" "$GALLERY_PID" "$PLAYGROUND_GALLERY_TARGET/health" "${GALLERY_STARTUP_TIMEOUT:-30}"; then
  echo "场景服务启动失败，已停止页面启动。日志: $GALLERY_LOG" >&2
  tail -n 40 "$GALLERY_LOG" >&2
  exit 1
fi
echo "场景服务已就绪: $PLAYGROUND_GALLERY_TARGET"

npx vite build
# 内网模式：把本机自签证书（只有公钥证书，不含私钥）放进页面目录，手机打开 /minicpmo-cert.crt 下载安装并信任，
# 浏览器才会把页面当作安全来源并允许麦克风 / 摄像头（证书不受信任时，有些手机浏览器会直接拒绝权限）。
[ -n "${PLAYGROUND_HTTPS_CERT:-}" ] && cp "$PLAYGROUND_HTTPS_CERT" dist/minicpmo-cert.crt
"$ROOT/playground/node_modules/.bin/vite" preview --host "$HOST" --port "$PORT" &
WEB_PID=$!
PIDS+=("$WEB_PID")
# 场景服务运行中退出时同步结束页面，避免留下不断报代理错误的半套服务。
# macOS 自带 bash 3.2 不支持 `wait -n <pid>`（bash 5.1+ 语法），改为轮询任一进程退出。
set +e
while kill -0 "$GALLERY_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 0.2
done
if kill -0 "$WEB_PID" 2>/dev/null; then
  # 页面进程还在运行，说明场景服务先退出；停止页面并视为失败。
  echo "场景服务已退出，正在停止页面服务。日志: $GALLERY_LOG" >&2
  tail -n 40 "$GALLERY_LOG" >&2
  STATUS=1
else
  # 页面进程先退出；回收它的退出码（若场景服务也已退出，同样视为失败）。
  wait "$WEB_PID"
  STATUS=$?
  if ! kill -0 "$GALLERY_PID" 2>/dev/null; then
    echo "场景服务已退出，正在停止页面服务。日志: $GALLERY_LOG" >&2
    tail -n 40 "$GALLERY_LOG" >&2
    [ "$STATUS" -ne 0 ] || STATUS=1
  fi
fi
set -e
exit "$STATUS"
