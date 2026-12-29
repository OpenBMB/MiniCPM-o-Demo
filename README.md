<div align="center">

<a href="#overview"><img src="./docs/assets/minicpm-o-5_5_en.png" alt="MiniCPM-o 5.5 · Native full-duplex omnimodal agent model" width="100%"></a>

**MiniCPM-o 5.5 · Listen, watch and speak while thinking and acting.**

**MiniCPM-o 5.5 Demos** — a runnable, customizable, and extensible full-duplex omni-modal agent example.

[![Model](https://img.shields.io/badge/Model-MiniCPM--o%205.5-4f46e5?style=flat-square)](https://huggingface.co/openbmb/MiniCPM-o-5_5)
[![MiniCPM-o 5.5 API](https://img.shields.io/badge/MiniCPM--o%205.5%20API-Docs-0ea5e9?style=flat-square)](https://platform.modelbest.ai/console/docs/api/o5_5)
[![Full-duplex](https://img.shields.io/badge/Full--duplex-Omni--modal-22c55e?style=flat-square)](#core-capabilities)

<p>
  <sub><a href="https://platform.modelbest.ai/playground/duplex">Official Platform</a> &nbsp;|&nbsp; <a href="./README_zh.md">简体中文</a> · English</sub>
</p>

</div>

[Overview](#overview) · [Core Capabilities](#core-capabilities) · [Application Contents](#application-contents) · [Quick Start](#quick-start) · [Configuration & Limitations](#configuration--limitations)

## Overview

MiniCPM-o 5.5 is the world's first **native full-duplex omnimodal agent model**. It can call tools autonomously during continuous speech and video interaction, **listening, watching and speaking while thinking and acting**.

Full-duplex means more than "finish speaking, then answer." In a continuous audio-visual stream, the model can listen, watch, and speak at the same time: it keeps accepting new instructions while speaking, continues the conversation while tools are running, and responds at any time to interruptions, follow-up questions, and corrections.

This repository provides runnable full-duplex omni-modal agent examples built on the MiniCPM-o 5.5 API, serving as a starting point for custom agents.

Try it now on the [Official Platform](https://platform.modelbest.ai/playground/duplex).

## Core Capabilities

- **Native full-duplex tool calling.** The model can call tools autonomously during a continuous conversation without interrupting it; results can be delivered through speech, UI cards, or annotations.
- **Continuous audio-video interaction.** Stream real-time audio together with camera or screen video, listening, watching, and speaking at the same time while supporting interruptions, follow-up questions, and corrections.
- **Continuous visual understanding.** Understand changing scenes over time, supporting object grounding, dynamic tracking, and multi-turn visual Q&A.

## Application Contents

<table>
  <tr>
    <td width="50%" valign="top"><b>Main Application</b><br/>
      <img src="docs/assets/app-main-en.png" width="100%" alt="MiniCPM-o 5.5 main application: full-duplex conversation, visual input, and tool calling" />
    </td>
    <td width="50%" valign="top"><b>Playground</b><br/>
      <img src="docs/assets/playground-en.png" width="100%" alt="MiniCPM-o 5.5 Playground: independently runnable interactive scenes" />
    </td>
  </tr>
</table>

### Main Application

The main application is a ready-to-use full-duplex session interface for experiencing the model directly or as a foundation for your own application.

- **Session modes**: Switch between voice full-duplex, audio-video full-duplex, and interactive-card experiences based on the tool and visual toggles.
- **Continuous interaction**: Supports interruptions, follow-up questions, and corrections at any time, as well as muting the microphone, starting a new conversation, or ending the current session.
- **Tools and cards**: Supports built-in and custom function tools, with results rendered as speech, UI cards, annotations, or application state.
- **Input and language switching**: Switch between camera and screen sharing or change the interface language; changing tools, toggling video, or switching languages starts a new session.
- **Connection settings**: Enter the API key and API address in the page, and enable or disable FC (function call) mode according to device capabilities.

### Playground

The Playground is a set of self-contained interactive scenes and a reference for building new ones. Each scene defines its input sources, task prompt, tools, and local UI, while reusing the shared full-duplex session and protocol layers.

- **Independent scenes**: Each scene organizes multimodal input, voice interaction, and local state around its own task.
- **Shared foundation**: Real-time session and protocol logic are shared, so scenes only need to focus on task behavior, input policy, and result presentation.
- **Extensible by design**: Scenes can be enabled, disabled, or added in code, and you can use an existing scene as a template for new ones.

### Customization

| Layer | What you can customize |
| --- | --- |
| Model access | Model service endpoint, authentication, FC toggle, and same-origin proxy; reuse the existing real-time session protocol. |
| Input and context | Microphone, camera, screen, canvas, and local files; system prompts, context policies, and audio/video parameters. |
| Scenes and state | Task goals, input sources, event hooks, and scene state; enable, disable, or add scenes as needed. |
| Tools and actions | Custom function tools and executors, with results rendered as speech, annotations, cards, or application state. |
| UI and presentation | Reuse the session controller and protocol while replacing or extending React views, cards, annotations, and result rendering. |
| Deployment | Local/LAN startup, reverse proxy, subpath deployment, environment variables, and runtime presets. |

## Quick Start

### Requirements

- Node.js >= 22.12
- Python 3 and pip (scene-service dependencies are installed automatically into `app/.venv`; PyTorch is not required)
- A modern browser with microphone and camera support
- A valid MiniCPM-o 5.5 API key

### Get an API Key

Visit the [ModelBest Platform](https://platform.modelbest.ai/) to get an API key. The default API endpoint is `https://api.modelbest.ai`, and the model is fixed to `MiniCPM-o-5.5`.

### Local Model Deployment

In addition to API access, the full inference stack can be deployed locally on Apple Silicon Macs; see the [local deployment guide](https://github.com/tc-mb/llama.cpp-omni/blob/master/docs/SKILL.md).

<details>
<summary><b>Can't find gateway.py or worker.py?</b></summary>

<br/>

If `gateway.py` and `worker.py` referenced by the local deployment guide are not present in this branch, clone the `o4.5` branch of this repository to obtain them. Currently, only local deployment relies on that branch; the rest of the repository does not, and this dependency will be removed later.

</details>

### Run the Main Application

```sh
cd app/playground
npm ci
cd ..
./start.sh local
```

Open <http://127.0.0.1:9529> and enter your API key in Connection Settings to start a session.

For LAN access, use `./start.sh lan`. The service automatically enables HTTPS so browsers can grant microphone and camera permissions.

### Run the Playground

```sh
cd playground
npm ci
VITE_PLAYGROUND_DEFAULT_API="https://api.modelbest.ai" npm run dev
```

Open <http://127.0.0.1:18805>, click API Key in the top-right corner, and enter your key to start.

## Configuration & Limitations

### Tools

Some built-in tools require third-party service keys. Without these keys, the application still starts, and basic dialogue and scenes that do not depend on them work normally; tools without a configured key are not exposed to the model.

Select a preferred search provider with `--search-provider`. If the preferred provider has no key, the application automatically falls back to the other configured search provider; if neither is configured, the search tool is disabled.

```sh
./start.sh local --search-provider serp
./start.sh local --search-provider tavily
```

The corresponding search keys are `SERP_API_KEY`, `SERP_HK_API_KEY`, or `TAVILY_API_KEY`. Additional tools can be configured by pointing `AGENT_TOOLS_CONFIG` to a JSON file outside the repository; tool keys are used only on the server and are never sent to the browser.

### Device Compatibility

On devices or deployment environments that do not support tool calling, FC mode can be disabled at startup:

```sh
./start.sh local --disable-fc
```

The page then hides the tool toggle and tool-dependent entry points, retaining basic dialogue and features that do not require tools.

### Self-hosted Model Service

To use a self-hosted or privately deployed model service, change the API address in Connection Settings or specify it at startup:

```sh
./start.sh local "wss://<host>/v1/realtime"
```

## FAQ

<details>
<summary><b>Can I start the application without configuring third-party tool keys?</b></summary>

<br/>

Yes. The application starts normally, and basic dialogue and scenes that do not depend on third-party services are available immediately; tools without configured keys are disabled and no configuration warning is shown.

</details>

<details>
<summary><b>What should I do if my device does not support FC mode?</b></summary>

<br/>

Start with `./start.sh local --disable-fc`. The page hides the tool toggle and tool-dependent entry points; other features are unaffected.

</details>

<details>
<summary><b>How do I access the app from another device on the LAN?</b></summary>

<br/>

Start with `./start.sh lan`; the service automatically enables HTTPS. Open the HTTPS address printed in the terminal from another device on the same LAN.

</details>

## More Applications

- [CPM-o Desktop](https://github.com/OpenBMB/CPM-o-Desktop): An open-source full-duplex omni-modal agent desktop application for MiniCPM-o 5.5 and other omni-modal models.
