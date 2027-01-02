<div align="center">

<a href="#项目简介"><img src="./hub/docs/assets/minicpm-o-5_5_zh.png" alt="MiniCPM-o 5.5 · 原生全双工全模态智能体模型" width="100%"></a>

**MiniCPM-o 5.5 · 边看边听边说，边思考边行动。**

**MiniCPM-o 5.5 Demos** — 可运行、可裁剪、可扩展的全双工全模态 Agent 示例。

[![Model](https://img.shields.io/badge/Model-MiniCPM--o%205.5-4f46e5?style=flat-square)](https://huggingface.co/openbmb/MiniCPM-o-5_5)
[![MiniCPM-o 5.5 API](https://img.shields.io/badge/MiniCPM--o%205.5%20API-Docs-0ea5e9?style=flat-square)](https://platform.modelbest.cn/console/docs/api/o5_5)
[![Full-duplex](https://img.shields.io/badge/Full--duplex-Omni--modal-22c55e?style=flat-square)](#核心能力)

<p>
  <sub><a href="https://platform.modelbest.cn/playground/duplex">官方体验平台</a> &nbsp;|&nbsp; 中文 · <a href="./README.md">English</a></sub>
</p>

</div>

> **仓库结构：** 当前 DuFlex 实时 Demo 位于 [hub/](hub/README_zh.md)，上一代 Demo 原样保留在 [archive/](archive/README_zh.md)；本地 `llama.cpp-omni` 桥接层位于 [cpp/](cpp/README.md)。

[项目简介](#项目简介) · [核心能力](#核心能力) · [应用内容](#应用内容) · [快速开始](#快速开始) · [配置与限制](#配置与限制) · [开发](#开发) · [常见问题](#常见问题) · [更多应用](#更多应用)

## 项目简介

MiniCPM-o 5.5 是全球首个**原生全双工全模态智能体模型**。模型能够在连续的语音和视频交互中自主调用工具，做到**边听边看边说，边思考边行动**。

全双工不只是“说完再回答”。在连续的音视频流中，模型可以边听边看边说：说话时继续接收新指令，工具执行期间继续对话，并随时响应打断、追问和改口。

本仓库通过 [hub/](hub/README_zh.md) 提供五个可直接运行的全双工全模态 Agent 示例，通过 MiniCPM-o 5.5 API 接入模型，可作为构建自定义 Agent 的起点。

欢迎前往[官方体验平台](https://platform.modelbest.cn/playground/duplex)立即体验。

## 核心能力

- **全双工原生工具调用。** 模型可在连续对话中自主调用工具，无需中断会话；结果可通过语音、界面卡片或标注同步呈现。
- **连续音视频交互。** 同时接收实时音频与摄像头或屏幕画面，边听边看边说，支持随时打断、追问与改口。
- **连续视觉理解。** 持续理解变化中的画面，支持目标定位、动态跟随与多轮视觉问答。

## 应用内容

### 五个场景

| 场景 | 可以做什么 | 试一试 |
| --- | --- | --- |
| **日常助手** | 语音聊天、查天气和路线、联网搜索，也可以打开摄像头、共享屏幕或选择本地音视频文件。结果以语音和卡片呈现。 | 「从北京南站到天安门广场怎么走？」 |
| **眼力裁判** | 把几个选项放进摄像头或共享屏幕的画面，裁判先用光斑标出答案，再解释理由。 | 「哪个最便宜？」 |
| **水果侠客** | 和 AI 抢切水果，一局 60 秒，开口就能改变对手的目标。 | 「只切香蕉」，再说「自由切」 |
| **看图陪练** | 选示例图或上传照片，跟着箭头学单词、练发音。中文通话学英语，英文通话学中文，界面分别显示为「英语陪练」和「中文陪练」。 | 「图里的沙发用英语怎么说？」 |
| **绘本搭档** | 你来画，AI 来讲，边画边改剧情。结束创作后逐页配音，可下载离线 HTML 绘本。 | 画一座房子，再说说谁住在里面 |

### 通用功能

- **连续交互**：支持随时打断、追问和改口，也可以静音麦克风（快捷键 M）或结束当前通话。
- **语言切换**：界面语言和通话语言相互独立，默认都是英文。通话语言需在通话前选择。
- **画面切换**：日常助手可在视频通话中切换摄像头与共享屏幕，并在通话前选择普通或高清。
- **对话与 Unit**：在「对话」中查看回复和工具调用，在「Unit」中逐条查看输入、语音、思考和工具调用。
- **设置**：可选择音频设备、开关字幕。打开「开发者选项」后，可调整播放缓冲；日常助手和眼力裁判还可调整分辨率与切片，日常助手可编辑提示词。

### 可定制项

| 层次 | 可定制内容 |
| --- | --- |
| 模型接入 | 在 `.env` 中设置模型服务地址、API Key 和模型名；[实时协议](hub/src/scenes/realtime.ts)由各场景共用。 |
| 输入与上下文 | 麦克风、摄像头、屏幕、画布与本地文件；系统提示、音色和音视频参数。 |
| 场景与状态 | 每个[场景](hub/src/scenes/)自行定义任务提示、工具和本地界面，可按需修改、删除或新增。 |
| 工具与动作 | 在[本地服务](hub/server/tools.mjs)中接入第三方接口，并将结果映射为语音、标注或卡片。 |
| 界面与呈现 | 复用[通话控制](hub/src/call.ts)，替换或扩展 React 界面和卡片。 |

### 用 AI 新增场景

`hub/` 最有意思的地方之一，是它把“怎么做一个场景”也交给了 AI。仓库自带 [create-scene](hub/.agents/skills/create-scene/SKILL.md) skill（同时提供 [Claude Code 入口](hub/.claude/skills/create-scene/SKILL.md)），可在 Claude Code 或 Codex 中使用。在 `hub/` 目录打开工具后，不需要先理解实时协议或前端结构，直接说出想法即可，例如：

> 帮我新增一个场景：AI 每次说一条线索，我来猜是什么动物，猜对了加一分。

AI 会先复述一句话：用户做什么、AI 如何回应、屏幕上会出现什么。然后它会从最接近的内置场景出发，完成新场景的页面、提示词、工具、中英文介绍、图标占位和测试。新场景放在 `hub/src/scenes/<id>/`，会自动出现在首页，不需要修改场景列表。缺少图标或插画时，使用占位内容即可；涉及授权录音或真实模型调用时，skill 也会先说明。

## 快速开始

### 环境要求

- Node.js >= 22.12
- 支持麦克风与摄像头的现代桌面浏览器，推荐 Chrome，窗口不小于 1024 × 720
- 一个可用的 MiniCPM-o 5.5 API Key

### 获取 API Key

前往 [ModelBest 开放平台](https://platform.modelbest.cn/) 获取 API Key。默认 API 地址为 `wss://api.modelbest.cn/v1/realtime`，模型为 `MiniCPM-o-5.5`。

### 本地部署模型

除通过 MiniCPM-o 5.5 API 接入外，也可在 Apple Silicon Mac 上本地部署完整推理链路，详见[本地部署指南](https://github.com/tc-mb/llama.cpp-omni/blob/master/docs/SKILL_cn.md)。桥接脚本 `gateway.py` 和 `worker.py` 位于仓库一级目录 [`cpp/`](cpp/README.md)。部署完成后，可按[自建模型服务](#自建模型服务)配置 `hub/.env`。

### 运行

进入 `hub/` 目录后运行：

```sh
cd hub
npm ci
cp -n .env.example .env
```

打开 `.env`，在 `API_KEY` 中填入密钥，然后启动：

```sh
npm start
```

打开 <http://127.0.0.1:18805>，选择场景即可开始体验。不填 API Key 也可以预览界面。修改 `.env` 后需要重启服务。

> [!IMPORTANT]
> 日常助手的天气、地图和联网搜索需要另外配置第三方服务，见[日常助手所需的服务](#日常助手所需的服务)。其余四个场景只需要 MiniCPM-o 5.5 API Key。

## 配置与限制

### 日常助手所需的服务

要使用日常助手的完整功能，需要自行申请以下服务的 Key。将 `.env.example` 复制为 `.env` 后，填入对应的 URL 和 Key。`.env.example` 已写好各服务的默认 URL，通常只需填写 Key。

| 功能 | 服务 | `.env` 中的配置 |
| --- | --- | --- |
| 定位、地点搜索、路线和地图 | [高德地图 Web 服务](https://console.amap.com/) | `AMAP_BASE_URL`、`AMAP_API_KEY` |
| 实时天气和三天预报 | [WeatherAPI](https://www.weatherapi.com/) | `WEATHERAPI_BASE_URL`、`WEATHERAPI_KEY` |
| 中文通话的联网搜索 | [阿里云 IQS](https://aisearch.aliyun.com/) | `IQS_SEARCH_URL`、`IQS_API_KEY` |
| 英文通话的联网搜索 | [Tavily](https://docs.tavily.com/documentation/api-reference/endpoint/search) | `TAVILY_SEARCH_URL`、`TAVILY_API_KEY` |

- 按城市名搜索地点或规划路线时，可能额外调用高德行政区划接口（`/v5/district/global`）实时查询编码，复用同一个 Web 服务 Key。遇到同名城市可加上国家，如「加拿大伦敦」。
- 搜索服务跟随**通话语言**，不会互相替代。只用中文通话配置 IQS 即可，只用英文通话配置 Tavily 即可。
- 未配置的工具不会暴露给模型，应用仍可启动，语音聊天和不依赖这些服务的功能可正常使用。
- 点击页面右上角「使用说明」，可查看每项服务是否已配置。
- 工具密钥仅在服务端使用，不下发浏览器。

### 国际站

使用国际站时，在 [ModelBest 国际站](https://platform.modelbest.ai/) 获取 API Key，并在 `.env` 中同时更换地址和 Key：

```sh
REALTIME_URL=wss://api.modelbest.ai/v1/realtime
API_KEY=<国际站 API Key>
```

国际站不支持从中国大陆访问。

### 自建模型服务

如需接入自建或私有部署的模型服务，将 `REALTIME_URL` 改为对应地址，并按需修改 `REALTIME_MODEL`。服务需要兼容相同的实时协议和 Bearer 鉴权。远端地址须使用 `wss://`，本机地址也可使用 `ws://`。

### 隐私与费用

- 通话会将声音、所选画面、提示词和工具交互发送给模型服务。麦克风静音后，画面和共享屏幕的声音仍会发送。
- 日常助手开启工具时，默认提示词还会包含设备类型和操作系统（如网页端、macOS），不含浏览器完整标识。
- 查询内容会发送给对应的第三方服务。定位需要浏览器授权，位置交给高德处理。
- 应用不保存通话记录、录音或画稿，离开页面前请下载绘本。日常助手的设置和自定义提示词保存在当前浏览器，请勿填写密钥。
- 通话、绘本配音和第三方查询可能产生费用。

### 其他限制

- 服务仅监听本机，请勿将端口公开到网络。
- 绘本配音按实时语速生成，每页通常需要数秒，页数越多等待越久。
- 在浏览器中停止共享屏幕后，日常助手会转为新的语音会话，页面保留对话记录，模型上下文重新开始。

## 开发

以下命令在 `hub/` 目录执行：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 开发模式，改动后自动重新构建，刷新页面即可查看 |
| `npm run build` | 类型检查和生产构建 |
| `npm test` | 单元测试 |
| `npm run test:relay` | 转发测试，需要 OpenSSL |
| `npm run test:ui` | 页面测试，需要 Chrome，并先在另一个终端运行应用 |

测试不需要真实密钥。

## 常见问题

<details>
<summary><b>没有配置第三方工具密钥，能正常启动吗？</b></summary>

<br/>

可以。其余四个场景不受影响，日常助手也能正常聊天；未配置的天气、地图或搜索不会启用。

</details>

<details>
<summary><b>配置了搜索服务，为什么日常助手还是不能联网搜索？</b></summary>

<br/>

请检查通话语言：中文通话使用 IQS，英文通话使用 Tavily，与界面语言无关。同时确认 URL 和 Key 都已填写，并在修改 `.env` 后重启服务。

</details>

<details>
<summary><b>连接时提示 403 或连接中断怎么办？</b></summary>

<br/>

请确认 `REALTIME_URL` 与 `API_KEY` 来自同一个站点，且 Key 有 MiniCPM-o 5.5 的实时权限。国际站不支持从中国大陆访问。

</details>

<details>
<summary><b>端口被占用怎么办？</b></summary>

<br/>

使用 `PORT=18806 npm start` 更换端口。

</details>

## 更多应用

- [CPM-o Desktop](https://github.com/OpenBMB/CPM-o-Desktop)：面向 MiniCPM-o 5.5 及其他全模态模型的开源全双工全模态 Agent 桌面应用。
