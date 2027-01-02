<div align="center">

<a href="#overview"><img src="./docs/assets/minicpm-o-5_5_en.png" alt="MiniCPM-o 5.5 · Native full-duplex omnimodal agent model" width="100%"></a>

**MiniCPM-o 5.5 · See, listen, and speak while thinking and acting.**

**MiniCPM-o 5.5 Demos** — runnable, customizable, and extensible full-duplex omni-modal agent examples.

[![Model](https://img.shields.io/badge/Model-MiniCPM--o%205.5-4f46e5?style=flat-square)](https://huggingface.co/openbmb/MiniCPM-o-5_5)
[![MiniCPM-o 5.5 API](https://img.shields.io/badge/MiniCPM--o%205.5%20API-Docs-0ea5e9?style=flat-square)](https://platform.modelbest.ai/console/docs/api/o5_5)
[![Full-duplex](https://img.shields.io/badge/Full--duplex-Omni--modal-22c55e?style=flat-square)](#core-capabilities)

<p>
  <sub><a href="https://platform.modelbest.ai/playground/duplex">Official Platform</a> &nbsp;|&nbsp; <a href="./README_zh.md">简体中文</a> · English</sub>
</p>

</div>

[Overview](#overview) · [Core Capabilities](#core-capabilities) · [Application Contents](#application-contents) · [Quick Start](#quick-start) · [Configuration & Limitations](#configuration--limitations) · [FAQ](#faq)

## Overview

MiniCPM-o 5.5 is the world's first **native full-duplex omnimodal agent model**. It can call tools autonomously during continuous speech and video interaction, **listening, watching and speaking while thinking and acting**.

Full-duplex means more than "finish speaking, then answer." In a continuous audio-visual stream, the model can listen, watch, and speak at the same time: it keeps accepting new instructions while speaking, continues the conversation while tools are running, and responds at any time to interruptions, follow-up questions, and corrections.

This repository provides five runnable full-duplex omni-modal agent examples built on the MiniCPM-o 5.5 API, serving as a starting point for custom agents.

Try it now on the [Official Platform](https://platform.modelbest.ai/playground/duplex).

## Core Capabilities

- **Native full-duplex tool calling.** The model can call tools autonomously during a continuous conversation without interrupting it; results can be delivered through speech, UI cards, or annotations.
- **Continuous audio-video interaction.** Stream real-time audio together with camera or screen video, listening, watching, and speaking at the same time while supporting interruptions, follow-up questions, and corrections.
- **Continuous visual understanding.** Understand changing scenes over time, supporting object grounding, dynamic tracking, and multi-turn visual Q&A.

## Application Contents

### Five Scenes

| Scene | What it does | Try saying |
| --- | --- | --- |
| **Daily Assistant** | Chat by voice, check weather and routes, or search the web. You can also turn on the camera, share your screen, or choose a local audio/video file. Results appear as speech and cards. | "How do I get from Beijing South Station to Tiananmen Square?" |
| **Eagle-Eye Judge** | Show several choices through the camera or a shared screen. The judge highlights the answer first, then explains why. | "Which one is the cheapest?" |
| **Fruit Hero** | Race the AI to slice fruit in a 60-second round, and change its target just by speaking. | "Only slice bananas," then "Slice anything" |
| **Photo Coach** | Pick a sample or upload a photo, then follow the arrow to learn words and practice pronunciation. English calls teach Mandarin, and Chinese calls teach English; the app shows these as Chinese Coach and English Coach. | "How do I say sofa in Chinese?" |
| **Storybook Partner** | You draw, the AI tells the story, and the plot can change as you go. When you finish, each page is narrated and the book can be downloaded as offline HTML. | Draw a house, then say who lives there |

### Shared Features

- **Continuous interaction**: Supports interruptions, follow-up questions, and corrections at any time, as well as muting the microphone (press M) or ending the call.
- **Language switching**: Interface language and call language are independent, and both default to English. Choose the call language before starting a call.
- **Video switching**: Daily Assistant can switch between camera and screen sharing during a video call. Choose Standard or HD before the call.
- **Chat and Unit views**: See replies and tool calls in **Chat**, or inspect inputs, speech, thoughts, and tool calls one by one in **Unit**.
- **Settings**: Choose audio devices and toggle captions. **Developer options** adds playback buffering, resolution and slicing for Daily Assistant and Eagle-Eye Judge, and prompt editing for Daily Assistant.

### Create a Scene with AI

One of the most interesting parts of `hub/` is that it also teaches an AI coding agent how to build the next scene. The repository includes a [create-scene](.agents/skills/create-scene/SKILL.md) skill for Claude Code and Codex, with a [Claude Code entry point](.claude/skills/create-scene/SKILL.md). Open either tool in the repository and describe your idea in plain language, for example:

> Add a new scene where the AI gives one clue at a time, I guess the animal, and each correct guess scores a point.

## Quick Start

### Requirements

- Node.js >= 22.12
- A modern desktop browser with microphone and camera support, preferably Chrome, with a window of at least 1024 × 720
- A valid MiniCPM-o 5.5 API key

### Get an API Key

Visit the [ModelBest Platform](https://platform.modelbest.ai/) to get an API key. The realtime endpoint is `wss://api.modelbest.ai/v1/realtime`, and the model is `MiniCPM-o-5.5`.

### Local Model Deployment

In addition to API access, the full inference stack can be deployed locally on Apple Silicon Macs; see the [local deployment guide](https://github.com/tc-mb/llama.cpp-omni/blob/master/docs/SKILL.md). The bridge scripts `gateway.py` and `worker.py` are in [`../cpp/`](../cpp/README.md). After deployment, configure `.env` as described in [Self-hosted Model Service](#self-hosted-model-service).

If the machine cannot comfortably support tool mode (FC), we recommend the previous demo and starting it with FC disabled:

```sh
cd ../archive/app/playground
npm ci
cd ..
./start.sh local --disable-fc
```

### Run

```sh
npm ci
cp -n .env.example .env
```

Open `.env` and set `API_KEY`. The template uses `wss://api.modelbest.cn/v1/realtime` by default; update `REALTIME_URL` if you use a different service. Then start the application:

```sh
npm start
```

Open <http://127.0.0.1:18805> and choose a scene to start. You can preview the interface without an API key. Restart the server after editing `.env`.

## Configuration & Limitations

### Self-hosted Model Service

To use a self-hosted or privately deployed model service, set `REALTIME_URL` to its address and change `REALTIME_MODEL` if needed. The service must support the same real-time protocol and Bearer authentication. Remote addresses must use `wss://`; local addresses can also use `ws://`.

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development mode; rebuilds after changes, then refresh the page |
| `npm run build` | Type checking and production build |
| `npm test` | Unit tests |
| `npm run test:relay` | Relay test; requires OpenSSL |
| `npm run test:ui` | UI tests; requires Chrome and the application running in another terminal |

Tests do not need real keys.

## FAQ

<details>
<summary><b>Can I start the application without configuring third-party tool keys?</b></summary>

<br/>

Yes. The other four scenes are unaffected, and Daily Assistant can still chat; weather, maps, or search stay disabled until configured.

</details>

<details>
<summary><b>I configured a search service. Why can't Daily Assistant search the web?</b></summary>

<br/>

Check the call language: Chinese calls use IQS and English calls use Tavily, regardless of the interface language. Also make sure both the URL and key are set, and restart the server after editing `.env`.

</details>

<details>
<summary><b>What should I do if I see a 403 error or the connection drops?</b></summary>

<br/>

Make sure `REALTIME_URL` and `API_KEY` come from the same site and the key has real-time access to MiniCPM-o 5.5.

</details>

<details>
<summary><b>What if the port is already in use?</b></summary>

<br/>

Use `PORT=18806 npm start` to change the port.

</details>

## More Applications

- [CPM-o Desktop](https://github.com/OpenBMB/CPM-o-Desktop): An open-source full-duplex omni-modal agent desktop application for MiniCPM-o 5.5 and other omni-modal models.
