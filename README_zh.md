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

> **目录说明：** 当前 DuFlex 实时 Demo 位于 [hub/](hub/README_zh.md)，上一代 Demo 原样保留在 [archive/](archive/README_zh.md)；本地 `llama.cpp-omni` 桥接层位于 [cpp/](cpp/README.md)。

[项目简介](#项目简介) · [核心能力](#核心能力) · [实时场景](#实时场景) · [用 AI 新增场景](#用-ai-新增场景) · [快速开始](#快速开始) · [更多文档](#更多文档)

## 项目简介

MiniCPM-o 5.5 是全球首个**原生全双工全模态智能体模型**。模型能够在连续的语音和视频交互中自主调用工具，做到**边听边看边说，边思考边行动**。

全双工不只是“说完再回答”。在连续的音视频流中，模型可以边听边看边说：说话时继续接收新指令，工具执行期间继续对话，并随时响应打断、追问和改口。

[hub/](hub/README_zh.md) 把这种交互方式做成了一套可直接运行的 Web 示例：既有语音聊天、摄像头和屏幕共享，也有游戏、教学与创作；既可以原样体验，也可以裁剪、替换，作为自己应用的起点。

欢迎前往[官方体验平台](https://platform.modelbest.cn/playground/duplex)立即体验。

## 核心能力

- **全双工原生工具调用。** 模型可在连续对话中自主调用工具，无需中断会话；结果可通过语音、界面卡片或标注同步呈现。
- **连续音视频交互。** 同时接收实时音频与摄像头或屏幕画面，边听边看边说，支持随时打断、追问与改口。
- **连续视觉理解。** 持续理解变化中的画面，支持目标定位、动态跟随与多轮视觉问答。

## 实时场景

`hub/` 是一套完整、可裁剪的全双工 Web Demo：React 前端负责通话界面与场景呈现，Node.js 本地服务负责模型连接与工具调用。所有场景共用同一套实时协议、通话控制和 Unit 视图，API Key 只保存在本地服务端。

### 五个内置场景

| 场景 | 可以做什么 | 试一试 |
| --- | --- | --- |
| **日常助手** | 语音聊天、查天气和路线、联网搜索，也可以打开摄像头、共享屏幕或选择本地音视频文件。结果以语音和卡片呈现。 | 「从北京南站到天安门广场怎么走？」 |
| **眼力裁判** | 把几个选项放进摄像头或共享屏幕的画面，裁判先用光斑标出答案，再解释理由。 | 「哪个最便宜？」 |
| **水果侠客** | 和 AI 抢切水果，一局 60 秒，开口就能改变对手的目标。 | 「只切香蕉」，再说「自由切」 |
| **看图陪练** | 选示例图或上传照片，跟着箭头学单词、练发音。中文通话学英语，英文通话学中文。 | 「图里的沙发用英语怎么说？」 |
| **绘本搭档** | 你来画，AI 来讲，边画边改剧情。结束创作后逐页配音，可下载离线 HTML 绘本。 | 画一座房子，再说说谁住在里面 |

### 一套共用的通话体验

- **连续交互**：随时打断、追问和改口，也可以静音麦克风（快捷键 M）或结束当前通话。
- **对话与 Unit**：在「对话」中查看回复和工具调用，在「Unit」中逐条查看输入、语音、思考和工具调用。
- **设置与调试**：可选择音频设备、开关字幕，并在「开发者选项」中调整播放缓冲、分辨率、切片和提示词。
- **清晰的可裁剪结构**：每个场景各自保存提示词、工具、状态和界面样式，可以单独删改或替换。

## 用 AI 新增场景

`hub/` 最有意思的地方之一，是它把“怎么做一个场景”也交给了 AI。

仓库内置了 [create-scene skill](hub/.agents/skills/create-scene/SKILL.md)（同时提供 [Claude Code 入口](hub/.claude/skills/create-scene/SKILL.md)），可在 Claude Code 或 Codex 中使用。在 `hub/` 目录打开工具后，你不需要先理解实时协议和前端结构，只要像平时提需求一样说出想法，例如：

> 帮我新增一个场景：AI 每次说一条线索，我来猜是什么动物，猜对了加一分。

收到想法后，AI 会先复述一句话：用户做什么、AI 如何回应、屏幕上会出现什么。随后它会从最接近的内置场景出发，完成新场景的页面、提示词、工具、中英文介绍、图标占位和测试。

新场景统一放在 `hub/src/scenes/<id>/`，文件夹会自己注册到首页，不需要修改场景列表。缺少图标或插画时，AI 会先使用占位内容，不会停下来等素材；如果某个玩法需要授权录音或真实模型调用，它也会提前说明。

## 快速开始

在 `hub/` 目录中运行：

```sh
cd hub
npm ci
cp -n .env.example .env
# 在 .env 中填写 API_KEY
npm start
```

打开 <http://127.0.0.1:18805>。不填写 API Key 也可以预览界面；填写后即可发起真实模型调用。环境要求、日常助手所需的第三方服务、国际站与自建模型地址、隐私说明和开发命令见 [hub/README_zh.md](hub/README_zh.md)。

## 更多文档

- [hub/ 中文文档](hub/README_zh.md) · [English](hub/README.md)
- [create-scene skill](hub/.agents/skills/create-scene/SKILL.md)
- [archive/ 中文文档](archive/README_zh.md) · [English](archive/README.md)
- [cpp/ 本地桥接](cpp/README.md)
- [License](LICENSE)
