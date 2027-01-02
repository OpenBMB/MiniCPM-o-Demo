# MiniCPM-o App Frontend

MiniCPM-o 5.5 主应用的 React / TypeScript 前端。页面包含语音对话、视频对话、工具调用和 Gallery 入口；完整会话实现位于同级目录的 `shared/`。

## 启动

在 `app/` 目录直接启动完整应用：

```sh
./start.sh local
```

也可以单独运行前端：

```sh
cd app/playground
npm ci
npm run dev
```

默认监听 `127.0.0.1:5186`。`npm run build` 生成 `dist/`，`npm run preview` 预览构建产物，`npm run serve:app` 单独启动应用配置服务（默认 `127.0.0.1:5187`）。

## 模型连接

默认 API 地址为 `https://api.modelbest.cn`，模型固定为 `MiniCPM-o-5.5`。打开页面后在连接设置中填写 API Key。

浏览器直接连接 `wss://api.modelbest.cn/v1/realtime?mode=audio|omni&model=MiniCPM-o-5.5`，并通过 `map.realtime`、`map-api-key.<API_KEY>` 子协议认证，Key 不写入 URL。公开部署建议使用同源代理在服务端持有 API Key。

## 页面配置

复制 `.env.example` 为 `.env.local` 后按需修改：

| 变量 | 说明 |
| --- | --- |
| `VITE_PLAYGROUND_DEFAULT_API` | 默认 API 地址，默认 `https://api.modelbest.cn` |
| `PLAYGROUND_API_TARGET` | 可选，将 `/e/`、`/v1/` 转发到模型服务 |
| `PLAYGROUND_GALLERY_TARGET` | 可选，场景服务地址 |
| `PLAYGROUND_PUBLIC_BASE_PATH` | 运行时子路径前缀 |
| `VITE_PUBLIC_BASE_PATH` | 构建时子路径前缀 |
| `PLAYGROUND_HTTPS_CERT` / `PLAYGROUND_HTTPS_KEY` | 可选，HTTPS 证书与私钥路径 |

`VITE_PLAYGROUND_DEFAULT_API` 仅在构建或开发服务启动时生效，修改后需重启。

## 子路径部署

以 `/demo1/` 为例：

```sh
VITE_PUBLIC_BASE_PATH=/demo1/ npm run build
PLAYGROUND_PUBLIC_BASE_PATH=/demo1 npm run preview
```

反向代理剥离 `/demo1/` 前缀后转发到页面服务，并保留 `/speed-probe` 的 WebSocket Upgrade。
