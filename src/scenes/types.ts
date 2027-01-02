export type Tool = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    strict?: null;
  };
};
export type SentFrame = { id: string; jpeg: string };
export interface ActivityAccess {
  model: string;
  language: 'zh' | 'en';
  scene?: string;
  input?: SceneDefinition['input'];
}
export interface ActivityModule {
  english?: { prompt: string; tools: Tool[] };
  prompt: string;
  narrationPrompt?: string;
  tools: Tool[];
  create: (
    context: SceneContext & { speechSeen: () => boolean; micActive: () => boolean },
    endSession: () => void,
    frame?: HTMLCanvasElement,
    readSentFrame?: (id?: string) => SentFrame | undefined,
  ) => Scene;
}

type Language = 'zh' | 'en';
export interface SceneText {
  title: string;
  description: string;
  intro: string;
  steps: { title: string; text: string }[];
  help: string;
  examples?: string[];
}
interface SharedDefinition {
  copy: Record<Language, SceneText>;
  /** Replaces copy when the call language is English. */
  englishCallCopy?: Record<Language, SceneText>;
  /** Lists the example phrases on the intro page. */
  showExamples?: boolean;
}
/** A custom page. Canvas scenes also send the drawn frame to the model every second. */
interface PageDefinition extends SharedDefinition {
  input: 'audio' | 'canvas';
  module: ActivityModule;
  /** Keeps the page on screen after the call ends. */
  keepResult?: boolean;
  /** Number of sent frames available through readSentFrame. Defaults to 1. */
  frameHistory?: number;
}
/** Live camera or screen. The app shows the video and the point_at highlight. */
interface CameraDefinition extends SharedDefinition {
  input: 'camera';
  instructions: (language: Language) => string;
  tools: (language: Language) => Tool[];
}
export type SceneDefinition = PageDefinition | CameraDefinition;

export interface SceneEvent {
  type: string;
  input_id?: string;
  unit_index: number;
  reason: string;
  audio?: string;
  steps?: unknown;
  error?: { message?: string };
  tool_call_id?: string;
  call?: { name: string; arguments: unknown };
}
export interface Scene {
  render(): void;
  onReady?(): void;
  onUnitStarted?(event: SceneEvent): void;
  onSpokenDelta?(event: SceneEvent, text: string): void;
  onSpokenEnd?(event: SceneEvent): void;
  onToolCallBegin?(event: SceneEvent): void;
  onToolCallDone?(event: SceneEvent): void;
  pause?(): void;
  dispose(): void;
}
export interface SceneContext {
  access: ActivityAccess;
  en: boolean;
  camera: boolean;
  stageEl: HTMLElement;
  note?(text: string): void;
  shell: { setStatus(message: string): void };
  getClient():
    | {
        sendToolResult(result: { toolCallId: string; content: string; ok?: boolean }): void;
        sendStandaloneEvent(event: { eventId: string; content: string }): void;
      }
    | undefined;
}
export interface SessionController {
  snapshot(): { muted: boolean; paused: boolean };
  mixerLevels(): { mic: number };
  pause(): void;
  acceptPlayback?: (event: SceneEvent) => boolean;
}
export const MIC_SPEECH_DB = -35;
