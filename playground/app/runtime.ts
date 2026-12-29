import { SessionController } from "../../app/playground/shared/session/controller";
import {
  DEFAULT_API_BASE,
  defaultsFor,
} from "../../app/playground/shared/session/options";
import { apiBase as normalizeApiBase } from "../../app/playground/shared/session/urls";
import {
  SYSTEM_PREFIX_EN_NO_THINK,
  SYSTEM_PREFIX_ZH_NO_THINK,
  withVideoSlot,
} from "../../app/shared/core/system-prefixes";
import type { Card, Case } from "./catalog";
import { MIC_SPEECH_DB } from "../../app/shared/core/mic-policy";
import { InterruptGate } from "./interrupt";
import { getLang, t } from "../../app/playground/shared/i18n";
export { primeAudio } from "../../app/playground/shared/media/audio-unlock";
export let model = "MiniCPM-o-5.5";
export async function loadModel() {
  try {
    const response = await fetch("/v1/models", { cache: "no-store" });
    if (!response.ok) return model;
    const data = await response.json();
    const id = typeof data?.data?.[0]?.id === "string" ? data.data[0].id.trim() : "";
    if (id) model = id;
  } catch {
    return model;
  }
  return model;
}
export const refAudioLang = () => (getLang() === "en" ? "en" : "zh");
const API_KEY_STORAGE = "minicpm-o-playground-api-key";
export function getApiKey() {
  try {
    return localStorage.getItem(API_KEY_STORAGE)?.trim() || "";
  } catch {
    return "";
  }
}
export function setApiKey(value: string) {
  const key = value.trim();
  try {
    if (key) localStorage.setItem(API_KEY_STORAGE, key);
    else localStorage.removeItem(API_KEY_STORAGE);
  } catch {
    // Private browsing may not allow storage.
  }
}
export const apiBase = (lang = refAudioLang()) => {
  const url = new URL(DEFAULT_API_BASE);
  url.searchParams.set("ref_audio_lang", lang);
  return url.toString();
};
export function connectionSettings(lang = refAudioLang()) {
  const base = apiBase(lang);
  const apiKey = getApiKey();
  let apiKeyBase: string | undefined;
  if (apiKey) {
    try {
      apiKeyBase = normalizeApiBase(base);
    } catch {
      apiKeyBase = undefined;
    }
  }
  return { apiBase: base, apiKey, apiKeyBase };
}
export const prefix = (video: boolean) => {
  const text =
    getLang() === "en" ? SYSTEM_PREFIX_EN_NO_THINK : SYSTEM_PREFIX_ZH_NO_THINK;
  return video ? withVideoSlot(text) : text;
};

export function createCall(card: Card, entry: Case, video: boolean) {
  const id = "preset" in card ? card.preset : card.id;
  const supportsQuickInterrupt = card.id === "chat" || card.id === "idiom";
  const controller = new SessionController(
    {
      id,
      title: card.title,
      label: card.title,
      description: card.hint,
      icon: card.icon,
      protocol: "fc",
      group: "agent",
      prompts: [],
      accent: "#315efe",
    },
    { renderedAudioUploadUrl: "" },
  );
  let closed = false;
  // The app remounts the scene on start. Keep one capture surface per call.
  const frame = entry.videoSource === "canvas" ? document.createElement("canvas") : undefined;
  // Read only the outgoing JPEG from the app's bounded protocol log.
  function readSentFrame(id?: string) {
    const events = controller.protocolEvents;
    for (let i = events.length - 1; i >= 0; i--) {
      const { direction, event } = events[i];
      if (direction !== "client" || event.type !== "input.append") continue;
      const input = event.input;
      if (id && input?.input_id !== id) continue;
      const jpeg = input?.video_frames?.[0];
      if (jpeg) return { id: String(input.input_id), jpeg };
    }
  }
  let capture: MediaStream | undefined;
  function stopCapture() {
    capture?.getTracks().forEach((track) => track.stop());
    capture = undefined;
  }
  function hangUp() {
    void controller.stop();
    stopCapture();
  }
  let gate: InterruptGate | undefined;
  let monitor: number | undefined;
  function quickInterrupt(enabled: boolean) {
    window.clearInterval(monitor);
    gate = undefined;
    controller.acceptPlayback = undefined;
    if (closed || !enabled || !supportsQuickInterrupt) return;
    gate = new InterruptGate();
    controller.acceptPlayback = ({ unit_index }) =>
      gate?.allow(unit_index, performance.now()) ?? true;
    monitor = window.setInterval(() => {
      const { muted, phase } = controller.snapshot();
      if (phase !== "listening" && phase !== "speaking") return;
      const level = muted ? -60 : (controller.mixerLevels().mic ?? -60);
      gate?.sample(level >= MIC_SPEECH_DB, performance.now(), () =>
        controller.interruptPlayback(),
      );
    }, 40);
  }
  async function connect(stage: HTMLElement, preview: HTMLVideoElement, onEnd: () => void) {
    if (!getApiKey()) throw new Error(t("请先在 API Key 设置中填写 Key。"));
    const segments: unknown[] = [{ kind: "text", text: prefix(video) }];
    if (entry.prompt) segments.push({ kind: "text", text: entry.prompt });
    const settings = {
      ...defaultsFor(id),
      ...connectionSettings(),
      modelId: model,
      fcVideo: video,
      configReady: true,
      recordSession: false,
      audioGapDiagnostics: false,
      segmentsJson: JSON.stringify(segments),
      toolsJson: JSON.stringify(entry.tools || []),
      frontCamera: !frame,
      ...(frame ? { jpegQuality: 0.9 } : {}),
      // The app mirrors the selfie preview separately. Send legible text to O5.5.
      mirror: false,
    };
    controller.updateSettings(settings);
    await controller.loadModels(settings);
    if (closed) return;
    await controller.mountScene(
      stage,
      {
        css: "",
        create(ctx) {
          const context = {
            ...ctx,
            micActive: () => {
              const { muted, metrics } = controller.snapshot();
              return !muted && metrics.micDb >= MIC_SPEECH_DB;
            },
            speechSeen: () => !!controller.snapshot().metrics.micSpeechSeen,
          };
          const scene = entry.create?.(context, () => {
            if (closed) return;
            hangUp();
            onEnd();
          }, frame, frame ? readSentFrame : undefined) ?? { render() {} };
          if (entry.tools?.length && !scene.onToolCallDone)
            throw Error(t("当前场景未实现工具回执。"));
          return {
            ...scene,
            tools: () => entry.tools || [],
            onSpokenEnd(event) {
              gate?.end(event.unit_index, event.reason);
              scene.onSpokenEnd?.(event);
            },
          };
        },
      },
      settings,
    );
    if (!closed) await controller.start(settings, video ? preview : null, frame ? () => {
      if (!frame.captureStream) throw Error(t("当前浏览器不支持游戏画面采集。"));
      capture = frame.captureStream(8);
      return capture;
    } : undefined);
  }
  return {
    controller,
    connect,
    hangUp,
    supportsQuickInterrupt,
    // A gesture can make noise. Keep local playback interruption opt-in for idioms.
    quickInterruptDefault: card.id === "chat",
    quickInterrupt,
    close() {
      if (closed) return;
      closed = true;
      quickInterrupt(false);
      controller.dispose();
      stopCapture();
    },
  };
}
