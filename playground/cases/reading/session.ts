import {
  connectionSettings,
  createCall,
  model,
  prefix,
} from "../../app/runtime";
import { catalog, type Case } from "../../app/catalog";
import { InterruptGate } from "../../app/interrupt";
import { MIC_SPEECH_DB } from "../../../app/shared/core/mic-policy";
import { defaultsFor } from "../../../app/playground/shared/session/options";
import { getLang, t } from "../../../app/playground/shared/i18n";
import { loadPages } from "./paper";
import { reader } from "./reader";
import { annotate } from "./ink";
import prompt from "./prompt.txt?raw";
import promptEn from "./prompt.en.txt?raw";

import { loadRoom, locate } from "./rooms/scene";
import roomPrompt from "./rooms/prompt.txt?raw";
import roomPromptEn from "./rooms/prompt.en.txt?raw";

import { englishTurns } from "./english/turns";
import { point } from "./english/point";
import englishPrompt from "./english/prompt.txt?raw";
import englishPromptEn from "./english/prompt.en.txt?raw";

const query = new URLSearchParams(location.search);
export const paperMode = query.get("paper") === "1";
export const englishMode = !paperMode && query.get("rooms") !== "1";
export const entry: Case = paperMode
  ? {
      version: "reading-3",
      input: "video",
      prompt: prompt.trim(),
      promptEn: promptEn.trim(),
      tools: [annotate],
      create() {
        throw Error(t("共读页面未就绪，请刷新后再开始通话。"));
      },
    }
  : {
      version: englishMode ? "reading-english-3" : "reading-rooms-3",
      input: "video",
      prompt: (englishMode ? englishPrompt : roomPrompt).trim(),
      promptEn: (englishMode ? englishPromptEn : roomPromptEn).trim(),
      tools: [englishMode ? point : locate],
      create() {
        throw Error(t("看图页面未就绪，请刷新后再开始通话。"));
      },
    };

// The Gallery's default connect() opens the webcam. Use the same controller
// and its public takePreviewVideo hook for our own stream instead.
export function readingSession(index: number, upload: string) {
  const call = createCall(
    catalog.find((c) => c.id === "reading")!,
    entry,
    true,
  );
  const c = call.controller;

  // Rooms use native duplex. Preserve the paper version’s local playback policy.
  const gate = paperMode ? new InterruptGate() : null;
  let closed = false,
    monitor: number | undefined,
    stream: MediaStream | undefined;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(monitor);
    call.close();
    stream?.getTracks().forEach((t) => t.stop());
  }
  async function start(stage: HTMLElement, video: HTMLVideoElement) {
    const sceneSource = paperMode
      ? await loadPages().then((pages) => reader(index, pages))
      : await loadRoom(index, englishMode, upload);
    if (closed) return;
    const scenePrompt =
      getLang() === "en" ? (entry.promptEn ?? entry.prompt) : entry.prompt;
    const settings = {
      ...defaultsFor("reading"),
      ...(!paperMode && { playbackDelay: 500 }),
      ...connectionSettings(englishMode ? "en" : "zh"),
      modelId: model,
      fcVideo: true,
      configReady: true,
      recordSession: false,
      audioGapDiagnostics: false,
      mirror: false,
      frontCamera: false,
      jpegQuality: 0.9,
      segmentsJson: JSON.stringify([
        { kind: "text", text: prefix(true) },
        { kind: "text", text: scenePrompt },
      ]),
      toolsJson: JSON.stringify(entry.tools),
    };
    if (!settings.apiKey)
      throw Error(t("请先在 API Key 设置中填写 Key。"));
    c.updateSettings(settings);
    await c.loadModels(settings);
    if (closed) return;
    await c.mountScene(
      stage,
      {
        css: "",
        create(ctx) {
          const scene = sceneSource.create(ctx);
          if (englishMode) return englishTurns(c, ctx, scene);
          if (!gate) return scene;
          return {
            ...scene,
            onSpokenEnd(e) {
              gate.end(e.unit_index, e.reason);
            },
          };
        },
      },
      settings,
    );
    if (closed) return;
    if (gate) {
      c.acceptPlayback = ({ unit_index }) =>
        gate.allow(unit_index, performance.now());
      monitor = window.setInterval(() => {
        const { muted, phase } = c.snapshot();
        if (phase !== "speaking" && phase !== "listening") return;
        gate.sample(
          !muted && (c.mixerLevels().mic ?? -60) >= MIC_SPEECH_DB,
          performance.now(),
          () => {
            sceneSource.interrupt();
            return c.interruptPlayback();
          },
        );
      }, 40);
    }
    if (!sceneSource.frame.captureStream)
      throw Error(t("浏览器不支持共享当前画面，请使用桌面版 Chrome。"));
    await c.start(
      settings,
      video,
      () => (stream = sceneSource.frame.captureStream(8)),
    );
  }
  return { c, start, close };
}
