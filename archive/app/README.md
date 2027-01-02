# MiniCPM-o App

MiniCPM-o 5.5 主应用，提供语音 / 视频双工会话、工具调用、摄像头和 Gallery 场景，通过 Realtime API 连接模型服务。

本目录包含应用前端与场景服务；五个独立交互场景位于 `../playground/`，复用本目录的会话实现。

## 环境要求

- Node.js >= 22.12
- Python 3 与 pip

场景服务依赖会安装到 `app/.venv`，不需要 PyTorch。

## 启动

```sh
cd playground
npm ci
cd ..
./start.sh local
```

打开 <http://127.0.0.1:9529>。`local` 仅本机可访问；`lan` 允许内网访问并启用 HTTPS 自签证书。页面默认端口为 9529，场景服务默认端口为 10032，端口被占用时自动递增。

手机访问 `http://<host>:<port>/` 会自动进入手机版，也可直接打开 `/mobile/`。

不支持 FC 模式的设备可在启动时关闭 FC 模式，此时工具开关和 Gallery 场景不会显示：

```sh
./start.sh local --disable-fc
```

## 模型连接

默认 API 地址为 `https://api.modelbest.cn`，模型固定为 `MiniCPM-o-5.5`。在页面连接设置中填写 API Key 即可开始会话。

- 实时连接：`/v1/realtime?mode=audio|omni&model=MiniCPM-o-5.5`
- 浏览器通过 `map.realtime` 和 `map-api-key.<API_KEY>` 子协议认证，Key 不写入 URL。
- 如需接入自建服务，可在页面的连接设置中修改 API 地址，或启动时指定：`./start.sh local "wss://<host>/v1/realtime"`。
- 公开部署建议由同源服务代理模型连接并在服务端持有 API Key，不要将长期 Key 直接提供给浏览器。

## 工具配置

搜索工具通过 `--search-provider` 或 `AGENT_SEARCH_PROVIDER` 选择：

```sh
./start.sh local --search-provider serp
./start.sh local --search-provider tavily
```

- 搜索密钥：`SERP_API_KEY`、`SERP_HK_API_KEY` 或 `TAVILY_API_KEY`
- 更多工具配置：`AGENT_TOOLS_CONFIG` 指向仓库外的 JSON 配置文件
- 工具密钥仅在服务端使用，不下发浏览器

## 常用环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 页面起始端口，默认 `9529` |
| `GALLERY_PORT` | 场景服务起始端口，默认 `10032` |
| `AGENT_SEARCH_PROVIDER` | 搜索服务：`serp` 或 `tavily` |
| `AGENT_TOOLS_CONFIG` | 工具配置文件路径 |
| `GALLERY_SCENES` / `GALLERY_SCENES_DISABLED` | 仅启用或禁用指定场景，逗号分隔 |

前端单独运行和页面服务配置见 [playground/README.md](playground/README.md)。
