<div align="center">

<a href="#项目简介"><img src="./docs/assets/minicpm-o-5_5_zh.png" alt="MiniCPM-o 5.5 · 原生全双工全模态智能体模型" width="100%"></a>

**MiniCPM-o 5.5 · 边看边听边说，边思考边行动。**

**MiniCPM-o 5.5 Demos** — 可运行、可裁剪、可扩展的全双工全模态 Agent 示例。

[![Model](https://img.shields.io/badge/Model-MiniCPM--o%205.5-4f46e5?style=flat-square)](https://huggingface.co/openbmb/MiniCPM-o-5_5)
[![MiniCPM-o 5.5 API](https://img.shields.io/badge/MiniCPM--o%205.5%20API-Docs-0ea5e9?style=flat-square)](https://platform.modelbest.cn/console/docs/api/o5_5)
[![Full-duplex](https://img.shields.io/badge/Full--duplex-Omni--modal-22c55e?style=flat-square)](#核心能力)

<p>
  <sub><a href="https://platform.modelbest.cn/playground/duplex">官方体验平台</a> &nbsp;|&nbsp; 中文 · <a href="./README.md">English</a></sub>
</p>

</div>

> **归档 Demo：** 本目录保留上一代 MiniCPM-o 5.5 主应用和 Playground。当前 Demo 位于 [`../hub/`](../hub/README_zh.md)，共享的本地桥接层仍位于仓库一级目录 [`../cpp/`](../cpp/README.md)。

[项目简介](#项目简介) · [核心能力](#核心能力) · [应用内容](#应用内容) · [快速开始](#快速开始) · [配置与限制](#配置与限制)

## 项目简介

MiniCPM-o 5.5 是全球首个**原生全双工全模态智能体模型**。模型能够在连续的语音和视频交互中自主调用工具，做到**边听边看边说，边思考边行动**。

全双工不只是“说完再回答”。在连续的音视频流中，模型可以边听边看边说：说话时继续接收新指令，工具执行期间继续对话，并随时响应打断、追问和改口。

本仓库提供可直接运行的全双工全模态 Agent 示例，通过 MiniCPM-o 5.5 API 接入模型，可作为构建自定义 Agent 的起点。

欢迎前往[官方体验平台](https://platform.modelbest.cn/playground/duplex)立即体验。

## 核心能力

- **全双工原生工具调用。** 模型可在连续对话中自主调用工具，无需中断会话；结果可通过语音、界面卡片或标注同步呈现。
- **连续音视频交互。** 同时接收实时音频与摄像头或屏幕画面，边听边看边说，支持随时打断、追问与改口。
- **连续视觉理解。** 持续理解变化中的画面，支持目标定位、动态跟随与多轮视觉问答。

## 应用内容

<table>
  <tr>
    <td width="50%" valign="top"><b>主应用</b><br/>
      <img src="docs/assets/app-main-zh.png" width="100%" alt="MiniCPM-o 5.5 主应用：全双工对话、画面输入与工具调用" />
    </td>
    <td width="50%" valign="top"><b>Playground</b><br/>
      <img src="docs/assets/playground-zh.png" width="100%" alt="MiniCPM-o 5.5 Playground：可独立体验的交互场景" />
    </td>
  </tr>
</table>

### 主应用

主应用是开箱即用的全双工会话界面，可直接体验模型能力，也可作为业务应用的基础。

- **会话模式**：根据工具与画面开关，在语音全双工、音视频全双工和交互卡片体验之间切换。
- **连续交互**：支持随时打断、追问和改口，也可以在对话中静音麦克风、开始新对话或结束当前会话。
- **工具与卡片**：支持内置和自定义工具调用，工具结果可以以语音、界面卡片、标注或应用状态呈现。
- **输入与语言切换**：可在摄像头与屏幕共享之间切换画面源，也可切换界面语言；切换工具、开关画面或语言会开始一段新会话。
- **连接设置**：可在页面中填写 API Key 与 API 地址，并根据设备能力开启或关闭 FC（function call）模式。

### Playground

Playground 是一组相互独立的交互场景，也是新增场景的参考实现。每个场景自行定义输入源、任务提示、工具和本地界面，并复用公共的实时会话与协议层。

- **独立体验**：每个场景围绕自己的任务组织多模态输入、语音交互和本地状态。
- **统一骨架**：底层共用实时会话与协议实现，场景侧只需关注任务逻辑、输入策略和结果呈现。
- **按需扩展**：可在代码中启用、停用或新增场景，也可复制现有场景作为新场景的起点。

### 可定制项

| 层次 | 可定制内容 |
| --- | --- |
| 模型接入 | 模型服务地址、鉴权方式、FC 开关与同源代理；复用现有实时会话协议。 |
| 输入与上下文 | 麦克风、摄像头、屏幕、Canvas 与本地文件；系统提示、上下文策略和音视频参数。 |
| 场景与状态 | 任务目标、输入源、事件钩子与场景状态；场景可按需启用、停用或新增。 |
| 工具与动作 | 自定义 function tools 与执行器，并将结果映射为语音、标注、卡片或应用状态。 |
| 界面与呈现 | 复用会话控制器与协议，替换或扩展 React 界面、卡片、标注和结果视图。 |
| 部署方式 | 本地 / 局域网启动、反向代理、子路径部署、环境变量与运行时预设。 |

## 快速开始

### 环境要求

- Node.js >= 22.12
- Python 3 与 pip（场景服务依赖会自动安装到 `app/.venv`，无需 PyTorch）
- 支持麦克风与摄像头的现代浏览器
- 一个可用的 MiniCPM-o 5.5 API Key

### 获取 API Key

前往 [ModelBest 开放平台](https://platform.modelbest.cn/) 获取 API Key。默认 API 地址为 `https://api.modelbest.cn`，模型固定为 `MiniCPM-o-5.5`。

### 本地部署模型

除通过 MiniCPM-o 5.5 API 接入外，也可在 Apple Silicon Mac 上本地部署完整推理链路，详见[本地部署指南](https://github.com/tc-mb/llama.cpp-omni/blob/master/docs/SKILL_cn.md)。桥接脚本 `gateway.py` 和 `worker.py` 位于仓库一级目录 [`../cpp/`](../cpp/README.md)。

### 运行主应用

```sh
cd app/playground
npm ci
cd ..
./start.sh local
```

打开 <http://127.0.0.1:9529>，在连接设置中填写 API Key 即可开始会话。

需要局域网访问时，使用 `./start.sh lan`。服务会自动启用 HTTPS，便于浏览器授权麦克风和摄像头。

### 运行 Playground

```sh
cd playground
npm ci
npm run dev
```

打开 <http://127.0.0.1:18805>，点击右上角 API Key 填入密钥即可开始体验。

## 配置与限制

### 工具

部分内置工具需要第三方服务密钥。未配置第三方 Key 时，应用仍可启动，基础对话与不依赖密钥的场景可正常使用；未配置 Key 的工具不会暴露给模型。

搜索工具通过 `--search-provider` 指定优先使用的服务；若首选服务未配置密钥，会自动改用另一个已配置密钥的搜索服务；两者都未配置时，搜索工具不启用。

```sh
./start.sh local --search-provider serp
./start.sh local --search-provider tavily
```

对应的搜索密钥为 `SERP_API_KEY`、`SERP_HK_API_KEY` 或 `TAVILY_API_KEY`。更多工具可通过 `AGENT_TOOLS_CONFIG` 指向仓库外的 JSON 配置；工具密钥仅在服务端使用，不下发浏览器。

### 设备兼容

不支持工具调用的设备或部署环境，可在启动时关闭 FC 模式：

```sh
./start.sh local --disable-fc
```

此时页面会隐藏工具开关与需要工具调用的入口，只保留基础对话与不依赖工具的功能。

### 自建模型服务

如需接入自建或私有部署的模型服务，可在页面连接设置中修改 API 地址，或启动时指定：

```sh
./start.sh local "wss://<host>/v1/realtime"
```

## 常见问题

<details>
<summary><b>没有配置第三方工具密钥，能正常启动吗？</b></summary>

<br/>

可以。应用会正常启动，基础对话与不依赖第三方服务的场景可以直接使用；未配置密钥的工具不会启用，也不会弹出配置提示。

</details>

<details>
<summary><b>设备不支持 FC 模式怎么办？</b></summary>

<br/>

使用 `./start.sh local --disable-fc` 启动。页面会隐藏工具开关和需要工具调用的入口，其他功能不受影响。

</details>

<details>
<summary><b>局域网内其他设备如何访问？</b></summary>

<br/>

使用 `./start.sh lan` 启动，服务会自动启用 HTTPS。同一局域网内的设备打开终端输出的 HTTPS 地址即可访问。

</details>

## 更多应用

- [CPM-o Desktop](https://github.com/OpenBMB/CPM-o-Desktop)：面向 MiniCPM-o 5.5 及其他全模态模型的开源全双工全模态 Agent 桌面应用。
