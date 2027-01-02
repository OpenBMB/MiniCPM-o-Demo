# MiniCPM-o Playground

五个独立交互场景，复用 `../app/` 的会话与协议实现。

## 启动

需要 Node.js >= 22.12。在仓库根目录运行：

```sh
cd playground
npm ci
npm run dev
```

打开 <http://127.0.0.1:18805>，点击右上角 API Key 填入密钥即可开始体验。默认仅监听本机，可通过 `O5_PORT` 修改端口。

浏览器直接连接模型 API，默认地址为 `https://api.modelbest.cn`，模型固定为 `MiniCPM-o-5.5`。API Key 仅保存在当前浏览器，不写入 URL。

实时通话需要浏览器麦克风授权，成语大会还需要摄像头。同一服务可打开多个标签页，每页独立连接。

## 场景

| 场景 | 说明 |
| --- | --- |
| [切水果](cases/fruit/README.md) | 通过语音指令切水果 |
| [看图讲故事](cases/story/README.md) | 共创画面并导出有声绘本 |
| [成语大会](cases/idiom/README.md) | 用声音和动作描述成语 |
| [开飞机](cases/flight/auto/README.md) | 通过语音指令控制飞行 |
| [看图学英语](cases/reading/README.md) | 看图问答和跟读 |

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `O5_PORT` | 本地服务端口，默认 `18805` |
| `VITE_PLAYGROUND_DEFAULT_API` | 默认模型 API 地址，默认 `https://api.modelbest.cn` |
