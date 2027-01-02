<div align="center">

<a href="#overview"><img src="./hub/docs/assets/minicpm-o-5_5_en.png" alt="MiniCPM-o 5.5 · Native full-duplex omnimodal agent model" width="100%"></a>

**MiniCPM-o 5.5 · See, listen, and speak while thinking and acting.**

**MiniCPM-o 5.5 Demos** — runnable, customizable, and extensible full-duplex omni-modal agent examples.

[![Model](https://img.shields.io/badge/Model-MiniCPM--o%205.5-4f46e5?style=flat-square)](https://huggingface.co/openbmb/MiniCPM-o-5_5)
[![MiniCPM-o 5.5 API](https://img.shields.io/badge/MiniCPM--o%205.5%20API-Docs-0ea5e9?style=flat-square)](https://platform.modelbest.ai/console/docs/api/o5_5)
[![Full-duplex](https://img.shields.io/badge/Full--duplex-Omni--modal-22c55e?style=flat-square)](#core-capabilities)

<p>
  <sub><a href="https://platform.modelbest.ai/playground/duplex">Official Platform</a> &nbsp;|&nbsp; <a href="./README_zh.md">简体中文</a> · English</sub>
</p>

</div>

> **Repository layout:** The current DuFlex realtime demo lives in [hub/](hub/README.md), the previous generation is preserved in [archive/](archive/README.md), and the local `llama.cpp-omni` bridge remains in [cpp/](cpp/README.md).

[Overview](#overview) · [Core Capabilities](#core-capabilities) · [Realtime Scenes](#realtime-scenes) · [Create a Scene with AI](#create-a-scene-with-ai) · [Quick Start](#quick-start) · [More Documentation](#more-documentation)

## Overview

MiniCPM-o 5.5 is the world's first **native full-duplex omnimodal agent model**. It can call tools autonomously during continuous speech and video interaction, **listening, watching, and speaking while thinking and acting**.

Full-duplex means more than "finish speaking, then answer." In a continuous audio-visual stream, the model can listen, watch, and speak at the same time: it keeps accepting new instructions while speaking, continues the conversation while tools are running, and responds at any time to interruptions, follow-up questions, and corrections.

[hub/](hub/README.md) turns that interaction model into a set of ready-to-run web examples: voice chat, camera and screen sharing, games, tutoring, and storytelling. You can try them as they are, or reshape and replace them as the starting point for your own application.

Try it now on the [Official Platform](https://platform.modelbest.ai/playground/duplex).

## Core Capabilities

- **Native full-duplex tool calling.** The model can call tools autonomously during a continuous conversation without interrupting it; results can be delivered through speech, UI cards, or annotations.
- **Continuous audio-video interaction.** Stream real-time audio together with camera or screen video, listening, watching, and speaking at the same time while supporting interruptions, follow-up questions, and corrections.
- **Continuous visual understanding.** Understand changing scenes over time, supporting object grounding, dynamic tracking, and multi-turn visual Q&A.

## Realtime Scenes

`hub/` is a complete, hackable full-duplex web demo: React powers the call interface and scene UI, while a local Node.js server handles model access and tool calls. Every scene shares the same realtime protocol, call controls, and Unit inspector, and your API key stays on the local server.

### Five Built-in Scenes

| Scene | What it does | Try saying |
| --- | --- | --- |
| **Daily Assistant** | Chat by voice, check weather and routes, or search the web. You can also turn on the camera, share your screen, or choose a local audio/video file. Results appear as speech and cards. | "How do I get from Beijing South Station to Tiananmen Square?" |
| **Eagle-Eye Judge** | Show several choices through the camera or a shared screen. The judge highlights the answer first, then explains why. | "Which one is the cheapest?" |
| **Fruit Hero** | Race the AI to slice fruit in a 60-second round, and change its target just by speaking. | "Only slice bananas," then "Slice anything" |
| **Photo Coach** | Pick a sample or upload a photo, then follow the arrow to learn words and practice pronunciation. Chinese calls teach English, and English calls teach Chinese. | "How do I say sofa in Chinese?" |
| **Storybook Partner** | You draw, the AI tells the story, and the plot can change as you go. When you finish, each page is narrated and the book can be downloaded as offline HTML. | Draw a house, then say who lives there |

### One Shared Call Experience

- **Continuous interaction**: Interrupt, follow up, or correct the model at any time, mute the microphone with `M`, or end the call.
- **Chat and Unit views**: Review replies and tool calls in Chat, or inspect each input, spoken response, thought, and tool action in Unit.
- **Settings and debugging**: Choose audio devices, toggle captions, and use Developer Options to adjust playback buffering, resolution, slicing, and prompts.
- **A clean starting point**: Each scene keeps its prompt, tools, state, and styles in one folder, so you can remove, edit, or replace it independently.

## Create a Scene with AI

One of the most interesting parts of `hub/` is that it also teaches an AI coding agent how to build the next scene.

The repository ships with a [create-scene skill](hub/.agents/skills/create-scene/SKILL.md), with a [Claude Code entry point](hub/.claude/skills/create-scene/SKILL.md). Open `hub/` in Claude Code or Codex and describe the experience in plain language. You do not need to understand the realtime protocol or frontend structure first. For example:

> Add a new scene where the AI gives one clue at a time, I guess the animal, and each correct guess scores a point.

From that single idea, the skill guides the agent to restate the experience in one sentence: what the user does, how the AI responds, and what appears on screen. It then starts from the closest built-in pattern and builds the new scene's page, prompts, tools, bilingual introduction, icon fallback, and tests.

New scenes live in `hub/src/scenes/<id>/`. The folder registers itself and appears on the home page after the built-in scenes, so no scene list needs editing. When icons or illustrations are missing, the agent uses placeholders instead of stalling; if a demo needs licensed recordings or a real paid call, it says so first.

## Quick Start

Run the demo from `hub/`:

```sh
cd hub
npm ci
cp -n .env.example .env
# Set API_KEY in .env
npm start
```

Open <http://127.0.0.1:18805>. Without an API key you can preview the scenes; adding the key enables live model calls. See [hub/README.md](hub/README.md) for requirements, third-party services used by Daily Assistant, international and self-hosted endpoints, privacy notes, and development commands.

## More Documentation

- [hub/ — English](hub/README.md) · [中文](hub/README_zh.md)
- [create-scene skill](hub/.agents/skills/create-scene/SKILL.md)
- [archive/ — English](archive/README.md) · [中文](archive/README_zh.md)
- [cpp/ local bridge](cpp/README.md)
- [License](LICENSE)
