#!/bin/bash
# playground 启动入口。用法：./start.sh [local|lan] [参数...]
#   ./start.sh         内网模式，同一网段的机器都能访问
#   ./start.sh local   只有本机能访问（调试用）
# 参数顺序随意，数字是本机页面端口，ws(s):// 或 http(s):// 开头的是模型网关地址。
# 不传模型网关时，启动后可在页面连接设置中填写：
#   ./start.sh local 5196
#   ./start.sh lan "wss://your-realtime-api.example.com/v1/realtime"
# 搜索工具：--search-provider serp|tavily（默认 serp），例如 ./start.sh local --search-provider tavily
# 关闭 FC 模式：--disable-fc，例如 ./start.sh local --disable-fc
# 可选环境变量：PORT（页面起始端口，默认 9529）、GALLERY_PORT（场景起始端口，默认 10032）。
# 本机端口被占用时自动递增查找。
# 复杂逻辑拆在 scripts/ 里：serve.sh 负责打包和起服务。
set -e
ROOT=$(cd "$(dirname "$0")" && pwd)

MODE=${1:-lan}
shift 2>/dev/null || true
PORT_ARG="" API_ARG=""
SEARCH_PROVIDER=${AGENT_SEARCH_PROVIDER:-serp}
DISABLE_FC=0
while (($#)); do
  arg=$1
  shift
  case "$arg" in
    --search-provider)
      (($#)) || { echo "--search-provider 需要指定 serp 或 tavily" >&2; exit 1; }
      SEARCH_PROVIDER=$1
      shift
      ;;
    --search-provider=*) SEARCH_PROVIDER=${arg#*=} ;;
    --disable-fc) DISABLE_FC=1 ;;
    ws://*|wss://*|http://*|https://*) API_ARG=$arg ;;
    ''|*[!0-9]*) echo "看不懂参数: $arg（数字是端口，网关地址要以 ws:// 或 http:// 开头，或用 --disable-fc 关闭 FC 模式）"; exit 1 ;;
    *) PORT_ARG=$arg ;;
  esac
done

case "$SEARCH_PROVIDER" in
  serp|tavily) export AGENT_SEARCH_PROVIDER=$SEARCH_PROVIDER ;;
  *) echo "搜索工具必须是 serp 或 tavily: $SEARCH_PROVIDER" >&2; exit 1 ;;
esac
echo "搜索工具: $AGENT_SEARCH_PROVIDER"

if ((DISABLE_FC)); then
  export VITE_PLAYGROUND_ALLOW_FC=0
  echo "FC 模式: 关闭"
else
  export VITE_PLAYGROUND_ALLOW_FC=1
fi

case "$MODE" in
  local|lan)
    [ -n "$PORT_ARG" ] && export PORT=$PORT_ARG
    exec "$ROOT/scripts/serve.sh" "$MODE" "$API_ARG"
    ;;
  *) echo "用法: $0 [local|lan] [端口或模型网关地址] [--disable-fc]"; exit 1 ;;
esac
