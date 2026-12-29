import type { LucideIcon } from 'lucide-react';

export type CaseId =
  'draw' | 'reading' | 'chat' | 'sales' | 'support' | 'fruit' |
  'audio-duplex' | 'video-duplex' | 'board' | 'uicard' | 'subagent' | 'rejection' | 'standalone';
export type SessionPhase =
  'idle' | 'connecting' | 'queued' | 'listening' | 'speaking' | 'generating' | 'error';
export type ContentPart = {
  type: 'text' | 'image' | 'audio' | 'video';
  text?: string;
  data?: string;
  name?: string;
  duration?: number;
};
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  content?: string | ContentPart[];
  pending?: boolean;
  failed?: boolean;
  files?: string[];
}
export interface CaseDefinition {
  id: CaseId;
  title: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: 'conversation' | 'agent';
  protocol: 'ordinary' | 'fc';
  accent: string;
  prompts: string[];
  promptIcons?: LucideIcon[];
  video?: boolean;
  loadScene?: () => Promise<SceneFactory>;
}
export interface SettingSpec {
  type: string;
  default: any;
  owner: 'request' | 'browser';
  min?: number;
  max?: number;
  step?: number;
  options?: (string | number)[];
}
export type SettingsSchema = Record<string, SettingSpec>;
export type SessionMode = 'tools' | 'toolsVideo' | 'plain' | 'plainVideo';
export interface ContextSettings {
  send: boolean;
  slidingWindowMode: 'off' | 'basic' | 'kv_surgery';
  basicHigh: number;
  basicLow: number;
  contextMaxUnits: number;
  textSink: number;
  textWindow: number;
}
export type ContextModes = Record<SessionMode, ContextSettings>;
export interface SessionSettings {
  mcpPresetIds?: string[];
  /** 高级选项的四模式上下文设置；确认后下一次会话使用。 */
  contextModes?: ContextModes;

  settingsSchema?: SettingsSchema;
  userOverrides?: (keyof SessionSettings)[];
  shareSource: string;
  configReady: boolean;
  apiBase: string;
  /** Credential for the configured API endpoint. */
  apiKey?: string;
  /** Credential scope for the normalized API base it was entered for. */
  apiKeyBase?: string;
  recordRenderedOutput?: boolean;
  /** 是否启用播放侧音频间隔诊断和文字标记。高级选项默认开启。 */
  audioGapDiagnostics?: boolean;
  binaryWebSocket?: boolean;
  webRtc?: boolean;
  /** 是否显示顶栏的会话输入/Unit 结果时序看板。高级选项默认开启。 */
  sessionCadenceBoard?: boolean;
  /** 迷你时序看板的横向时间缩放，相对于原始时间轴比例。 */
  sessionCadenceScale?: number;
  modelId: string;
  /** 独立测速探针地址；只影响右上角链路质量，不影响会话 API。 */
  speedProbeUrl?: string;
  gallery: string;
  presetSource: string;
  systemPrompt: string;
  generateAudio: boolean;
  playbackDelay: number;
  playbackPreference: boolean;
  fcVideo: boolean;
  segmentsJson: string;
  toolsJson: string;
  preset: string;
  slidingWindowMode: 'off' | 'basic' | 'kv_surgery';
  allowedSlidingModes: string[];
  basicHigh: number;
  basicLow: number;
  contextMaxUnits: number;
  textSink: number;
  textWindow: number;
  binaryDecision: boolean;
  speakThreshold: number;
  imageHD: boolean;
  /** 每帧的最大切片数，开关工具共用；由服务端执行。 */
  maxSliceNums: 1 | 2 | 3 | 4;
  /** 选切片时是否保留当前视频采集分辨率。 */
  lockVideoResolution: boolean;
  /** 摄像头尝试使用最高采集分辨率。 */
  highQualityVideo: boolean;
  /** 摄像头优先协商适合当前页面的 4:3 或 3:4 画幅。 */
  moderateQualityVideo: boolean;
  /** 摄像头使用 640 × 480 的采集尺寸。 */
  cameraVga: boolean;
  /** 发送给模型的视频帧编码。 */
  videoFrameEncoding: 'jpeg' | 'png';
  /** JPEG 编码质量，取值 0 到 1。 */
  jpegQuality: number;
  /** 是否在视频预览上显示实际协商到的采集分辨率。 */
  showCaptureResolution: boolean;
  recordCameraLocally: boolean;
  recordSession: boolean;
  recordingMime: string;
  recordingSubtitles: boolean;
  subtitleHeight: number;
  subtitleBottom: number;
  subtitleTop: number;
  screenSubtitleHeight: number;
  screenSubtitleBottom: number;
  screenSubtitleTop: number;
  inputMode: 'live' | 'file';
  inputFile?: File;
  fileAudioMode: 'file' | 'mic' | 'mixed';
  padBefore: number;
  padAfter: number;
  frameOffset: number;
  fileVolume: number;
  micTarget: number;
  micTrim: number;
  micMeasured: number;
  fileTarget: number;
  fileTrim: number;
  monitor: number;
  micDevice: string;
  speakerDevice: string;
  /** Mobile iOS only. Avoid system voice processing that can crackle during playback. */
  iosAudioCompatibility?: boolean;
  /** 电脑版主入口右侧的「对话 / Unit」调试面板，默认关闭；只影响显示，随时生效。 */
  debugSidePanel?: boolean;
  mirror: boolean;
  frontCamera: boolean;
  /** 主入口的画面来源：摄像头或共享屏幕（只在这次打开网页期间有效，不存）。 */
  videoSource?: 'camera' | 'screen';
  // 以下来自高级选项，整个页面共用一份（见 App 里的 advanced），开始会话时并进来。
  /** 听的时候每个 Unit 的 non-spoken budget；空着就用模型默认。 */
  listenBudget?: number | null;
  /** 说的时候每个 Unit 的 non-spoken budget；空着就用模型默认。 */
  speakBudget?: number | null;
  /** 开工具时系统提示的前缀段、任务段；空着就用预设原文。只有主入口的交互卡片会带上。 */
  systemPrefix?: string | null;
  systemTask?: string | null;
  /** 开工具又开画面时的前缀段、任务段；空着就用预设原文（前缀多一句画面说明）。 */
  systemPrefixVideo?: string | null;
  systemTaskVideo?: string | null;
  /** 关工具时的系统提示（纯语音 / 带画面各一份）；空着就用预设原文。 */
  systemPromptPlain?: string | null;
  systemPromptPlainVideo?: string | null;
  /** 主入口开工具时预设的 system segments（JSON），高级选项拿它显示前缀段、任务段的原文。 */
  systemDefaults?: string;
  /** 这一页会不会发出前缀段、任务段（主入口开工具时才会）。 */
  systemTextActive?: boolean;
}
/** 文本区里的一条：用户说的话（识别字幕）、模型说的话、思考、工具调用，按出现的先后排。 */
export type TimelineItem =
  | {
      id: string;
      kind: 'speech';
      text: string;
      open: boolean;
      unitIndex?: number;
      speechId?: string;
      inputId?: string;
    }
  | { id: string; kind: 'think'; text: string; open: boolean }
  /** 用户说的话（语音识别字幕），只用来显示，不会送给模型。 */
  | { id: string; kind: 'user'; text: string; open: boolean }
  | { id: string; kind: 'notice'; text: string }
  | {
      id: string;
      kind: 'audio_gap';
      gapMs: number;
      severity: 'warning' | 'critical';
      unitIndex?: number;
      inputId?: string;
    }
  | {
      id: string;
      kind: 'tool';
      callId: string;
      name: string;
      args: Record<string, any>;
      status: 'calling' | 'running' | 'done' | 'error';
      error?: string;
      cardTitle?: string;
    };
/** 浏览器发送的输入与服务端开始输出 Unit 的时序点。只保留元数据，不含音频或文本。 */
export type SessionCadenceEvent = {
  id: number;
  kind: 'input' | 'result';
  at: number;
  unitIndex?: number;
  inputId?: string;
  label?: string;
};
/** 进入某个 Unit 的一条输入事件：工具结果或外部注入的事件（input_event_slot 里的内容）。 */
export type UnitInput = { kind: 'tool_result' | 'event'; id: string; name?: string; text: string };
/** 某个 Unit 里 ai_non_spoken_slot 生成的一段：思考或工具调用。跨 Unit 的一段在每个 Unit 里各记自己的那部分。 */
export type UnitAction = {
  kind: 'think' | 'tool_call';
  callId?: string;
  name?: string;
  text: string;
  /** 这一段是从上一个 Unit 延续过来的。 */
  continued: boolean;
  done: boolean;
  error?: string;
};
/** 一个 Unit 的裸输出：模型收到了什么输入事件、在 spoken / non-spoken 两个槽各生成了什么。 */
export type UnitRecord = {
  index: number;
  inputs: UnitInput[];
  spoken: string;
  /** response.spoken.end 的 reason：listen / turn_eos / tts_pad / slot_eos / slot_end。 */
  spokenReason?: string;
  actions: UnitAction[];
  /** response.non_spoken.end 的 reason：eos / no_action / budget_reached。 */
  actionReason?: string;
  committed: boolean;
  /** 浏览器第一次收到这个 Unit 事件的时间（毫秒时间戳）。 */
  startedAt?: number;
  /** 这个 Unit 期间用户这边的状态：麦克风听到人声即 speaking。 */
  user?: 'speaking' | 'idle' | 'muted' | 'paused';
};
/** 一次会话里展示过的卡片（纯数据），回看旧会话时重画。 */
export type CardSnapshot = {
  items: { card: any; label: string; toolCallId?: string }[];
  current: number;
};
/** 场景执行完一次工具后交回给文本区的结果；没有返回值时按成功处理。 */
export type ToolOutcome = { error?: string; cardTitle?: string } | void;
export interface SessionView {
  phase: SessionPhase;
  configLoading: boolean;
  detail: string;
  error: string;
  sceneNotice?: string;
  messages: Message[];
  timeline: TimelineItem[];
  /** 会话时序看板使用的输入/结果事件，按客户端观察时间排列。 */
  cadence: SessionCadenceEvent[];
  /** 逐 Unit 的裸输出（只有 Agent 协议的会话有）。 */
  units: UnitRecord[];
  events: { id: number; type: string; text: string; time: string }[];
  startedAt: number | null;
  recordingSessionId: string;
  recordingUrl: string;
  cameraRecordingFilename: string;
  recordingPending: boolean;
  ledger: any[];
  sessionId: string;
  /** EA W3C trace-id used for this browser WebSocket session. */
  traceId: string;
  unit: number;
  micLevel: number;
  muted: boolean;
  camera: boolean;
  model: string;
  modelIdentity: Record<string, any>;
  modelSource: 'unavailable' | 'catalog' | 'session';
  configSource: 'unavailable' | 'catalog' | 'session';
  effectiveConfig: Record<string, any>;
  metrics: Record<string, any>;
  paused: boolean;
  forceListen: boolean;
  /** 当前会话已经展示过卡片：文本区让出上方 60% 给卡片。 */
  cardVisible: boolean;
  dirty: boolean;
}
// Existing scene modules remain isolated at this boundary. New views can be React-native.
export interface Scene {
  render(): void;
  /** Gallery-only state for read-only session history. */
  archive?(): unknown;
  restore?(snapshot: any): void;
  reset?(): void | Promise<void>;
  pause?(): void;
  dispose?(): void;
  onExternalEvent?(id: string, text: string): void;
  /** 点开始的那一刻，场景提前申请自己要用的浏览器权限（如定位）。 */
  requestPermissions?(defaults: any): void;
  prepareSystem?(segments: any[]): any[] | Promise<any[]>;
  presetOptions?: { id: string; label: string }[];
  fallbackQuickSetting?: string;
  buildQuickSettings?(defaults: any): Map<string, any>;
  tools?(defaults: any, preset?: string): any[];
  onReady?(): void;
  onUnitStarted?(event: any): void;
  onThinkBegin?(event: any): void;
  onThinkDelta?(event: any): void;
  onThinkEnd?(event: any): void;
  onToolCallBegin?(event: any): void;
  onToolCallDelta?(event: any, text: string): void;
  onToolCallDone?(event: any): ToolOutcome | Promise<ToolOutcome>;
  onMcpToolSettled?(): void;
  /** 文本区里点了某次 show_card，卡片区切到那张。 */
  focusCard?(toolCallId: string): void;
  /** 本会话展示过的卡片，存进会话记录供回看。 */
  cards?(): CardSnapshot;
  onSpokenDelta?(event: any, text: string): void;
  onSpokenEnd?(event: any): void;
}
export interface SceneContext {
  stageEl: HTMLElement;
  getClient: () => any;
  api: { base: string; url: (path: string) => string };
  assets: { base: string; url: (path: string) => string };
  demoId: string;
  readOnly?: boolean;
  shell: {
    setStatus: (text: string) => void;
    setDraft?: (text: string) => void;
    setNotice?: (text: string) => void;
    setCardVisible?: (visible: boolean) => void;
  };
}
export interface SceneFactory {
  create: (context: SceneContext) => Scene;
  css: string;
}
export const emptyView = (): SessionView => ({
  phase: 'idle',
  configLoading: false,
  detail: '',
  error: '',
  messages: [],
  timeline: [],
  cadence: [],
  units: [],
  events: [],
  startedAt: null,
  recordingSessionId: '',
  recordingUrl: '',
  cameraRecordingFilename: '',
  recordingPending: false,
  ledger: [],
  sessionId: '',
  traceId: '',
  unit: 0,
  micLevel: 0,
  muted: false,
  camera: false,
  model: '',
  modelIdentity: {},
  modelSource: 'unavailable',
  configSource: 'unavailable',
  effectiveConfig: {},
  metrics: {},
  paused: false,
  forceListen: false,
  cardVisible: false,
  dirty: false,
});

export interface ModelOption {
  id: string;
  object: 'model';
  name?: string;
  loaded_model?: Record<string, any>;
  capabilities?: { modes?: string[]; request_types?: string[] };
  status?: string;
}
