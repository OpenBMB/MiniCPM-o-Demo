import type {
  CaseId,
  ContentPart,
  ContextModes,
  ContextSettings,
  SessionMode,
  SessionSettings,
} from './types';
import { t } from '../i18n';
import { DEFAULT_JPEG_QUALITY } from '../media/video-frame';

export const MAX_SLICE_OPTIONS = [1, 2, 3, 4] as const satisfies readonly SessionSettings['maxSliceNums'][];

export function normalizeMaxSliceNums(value: unknown): SessionSettings['maxSliceNums'] {
  if (value === null || value === undefined || value === '') return 2;
  const n = Number(value);
  if (!Number.isFinite(n)) return 2;
  return Math.min(4, Math.max(1, Math.round(n))) as SessionSettings['maxSliceNums'];
}

export const MINICPM_MODEL_ID = 'MiniCPM-o-5.5';
export const DEFAULT_API_BASE =
  import.meta.env.VITE_PLAYGROUND_DEFAULT_API || 'https://api.modelbest.cn';
export const fcAllowed = import.meta.env.VITE_PLAYGROUND_ALLOW_FC !== '0';

// Deployments with an off-only backend must send that choice explicitly in every mode.
const defaultSlidingWindowMode =
  import.meta.env.VITE_PLAYGROUND_DEFAULT_SLIDING_WINDOW_MODE === 'off' ? 'off' : 'basic';
const sendDeploymentContext = defaultSlidingWindowMode === 'off';

// Bootstrap values only. Conversation defaults/schema are loaded from the application before use.
export function defaultsFor(id: CaseId, mobile = false): SessionSettings {
  return {
    configReady: false,
    userOverrides: [],
    shareSource: '',
    apiBase: DEFAULT_API_BASE,
    modelId: MINICPM_MODEL_ID,
    gallery: '',
    presetSource: '',
    systemPrompt: '',
    generateAudio: true,
    playbackDelay: 200,
    playbackPreference: false,
    fcVideo: false,
    segmentsJson: '',
    toolsJson: '',
    preset: '',
    slidingWindowMode: defaultSlidingWindowMode,
    allowedSlidingModes: ['off', 'basic', 'kv_surgery'],
    basicHigh: 32768,
    basicLow: 24576,
    contextMaxUnits: 250,
    textSink: 512,
    textWindow: 10240,
    binaryDecision: true,
    speakThreshold: 0.3,
    imageHD: false,
    maxSliceNums: 2,
    lockVideoResolution: true,
    highQualityVideo: false,
    moderateQualityVideo: false,
    cameraVga: false,
    videoFrameEncoding: 'jpeg',
    jpegQuality: DEFAULT_JPEG_QUALITY,
    showCaptureResolution: true,
    recordCameraLocally: false,
    recordSession: true,
    recordingMime: 'auto',
    recordingSubtitles: true,
    subtitleHeight: 25,
    subtitleBottom: 90,
    subtitleTop: 15,
    screenSubtitleHeight: 20,
    screenSubtitleBottom: 80,
    screenSubtitleTop: 30,
    inputMode: 'live',
    fileAudioMode: 'file',
    padBefore: 0,
    padAfter: 2,
    frameOffset: 0.5,
    micTarget: -23,
    micTrim: 0,
    micMeasured: -23,
    fileTarget: -33,
    fileTrim: 0,
    monitor: 50,
    fileVolume: id === 'audio-duplex' ? 1 : 0.3,
    micDevice: '',
    speakerDevice: '',
    mirror: false,
    frontCamera: !mobile && !['audio-duplex', 'video-duplex', 'uicard'].includes(id),
  };
}
/** Browser settings recorded in session.init for diagnostics. */
export function videoClientSettings(s: SessionSettings) {
  return {
    high_quality_video: s.highQualityVideo === true,
    ...(s.moderateQualityVideo && !s.highQualityVideo ? { moderate_quality_video: true } : {}),
    video_frame_encoding: s.videoFrameEncoding,
    ...(s.videoFrameEncoding === 'jpeg' ? { jpeg_quality: s.jpegQuality ?? DEFAULT_JPEG_QUALITY } : {}),
  };
}

export function wireContent(parts: ContentPart[], system = true) {
  return parts.flatMap((part) => {
    if (part.type === 'text') return part.text ? [{ type: 'text', text: part.text }] : [];
    if (!part.data) return [];
    return [
      {
        type: part.type,
        data: part.data,
        ...(!system ? { name: part.name } : {}),
        ...(part.type === 'video' || (!system && part.type === 'audio')
          ? { duration: part.duration }
          : {}),
      },
    ] as any[];
  });
}
/** System segments 里的前缀段（第一段文字）和任务段（最后一段文字）的位置。 */
export function systemTextSlots(segments: any[]) {
  const texts = segments.flatMap((segment, i) => (segment?.kind === 'text' ? [i] : []));
  return { prefix: texts[0] ?? -1, task: texts.length > 1 ? texts[texts.length - 1] : -1 };
}
/** 主入口的四种模式：开/关工具 × 开/关画面，各自一份系统提示。 */
export type PromptMode = SessionMode;
export function promptMode(tools: boolean, video: boolean): PromptMode {
  return tools ? (video ? 'toolsVideo' : 'tools') : video ? 'plainVideo' : 'plain';
}
/** 每种模式在高级选项里改过的文本存在哪几个设置项；开工具的分前缀段和任务段，关工具的只有一段。 */
export const PROMPT_FIELDS: Record<
  PromptMode,
  { prefix: keyof SessionSettings; task: keyof SessionSettings } | { text: keyof SessionSettings }
> = {
  tools: { prefix: 'systemPrefix', task: 'systemTask' },
  toolsVideo: { prefix: 'systemPrefixVideo', task: 'systemTaskVideo' },
  plain: { text: 'systemPromptPlain' },
  plainVideo: { text: 'systemPromptPlainVideo' },
};

/** 换上高级选项里改过的前缀段、任务段（开着画面时用画面那一份）；都没改就原样返回同一个数组。 */
export function withSystemText(segments: any[], s: SessionSettings) {
  const { prefix, task } = systemTextSlots(segments);
  const fields = PROMPT_FIELDS[promptMode(true, Boolean(s.fcVideo))] as {
    prefix: keyof SessionSettings;
    task: keyof SessionSettings;
  };
  const edits: [number, string | null | undefined][] = [
    [prefix, s[fields.prefix] as string | null | undefined],
    [task, s[fields.task] as string | null | undefined],
  ];
  if (!edits.some(([i, text]) => i >= 0 && typeof text === 'string')) return segments;
  return segments.map((segment, i) => {
    const text = edits.find(([at]) => at === i)?.[1];
    return typeof text === 'string' ? { ...segment, text } : segment;
  });
}
/** 每个模式拥有独立的开关和值；未指定部署策略时，开工具默认交由服务端决定。 */
export function defaultContextModes(): ContextModes {
  const create = (send: boolean): ContextSettings => ({
    send: send || sendDeploymentContext,
    slidingWindowMode: defaultSlidingWindowMode,
    // Keep the ordinary Audio and Omni defaults explicit in every session.
    basicHigh: 32768,
    basicLow: 24576,
    contextMaxUnits: 250,
    textSink: 512,
    textWindow: 10240,
  });
  return {
    tools: create(false),
    toolsVideo: create(false),
    plain: create(true),
    plainVideo: create(true),
  };
}
export function contextSettings(
  s: SessionSettings,
  tools: boolean,
  video: boolean,
): ContextSettings {
  return (
    s.contextModes?.[promptMode(tools, video)] ?? {
      send: !tools || sendDeploymentContext,
      slidingWindowMode: s.slidingWindowMode,
      basicHigh: s.basicHigh,
      basicLow: s.basicLow,
      contextMaxUnits: s.contextMaxUnits,
      textSink: s.textSink,
      textWindow: s.textWindow,
    }
  );
}
export function contextError(context: ContextSettings): string {
  if (!context.send) return '';
  if (context.slidingWindowMode === 'basic' && context.basicHigh <= context.basicLow)
    return t('Basic 滑窗启动阈值必须大于保留阈值。');
  return '';
}
export function contextPayload(context: ContextSettings) {
  const error = contextError(context);
  if (error) throw new Error(error);
  return context.send
    ? {
        sliding_window_mode: context.slidingWindowMode,
        ...(context.slidingWindowMode === 'basic'
          ? {
              basic_window_high_tokens: context.basicHigh,
              basic_window_low_tokens: context.basicLow,
            }
          : context.slidingWindowMode === 'kv_surgery'
            ? {
                context_max_units: context.contextMaxUnits,
                text_sink: context.textSink,
                text_sliding_window: context.textWindow,
              }
            : {}),
      }
    : {};
}
export function ordinaryPayload(s: SessionSettings, video: boolean) {
  return {
    fc_duplex: false,
    use_tts: s.generateAudio,
    ...(video ? { max_slice_nums: normalizeMaxSliceNums(s.maxSliceNums) } : {}),
  };
}

// Keep the old pages' configuration persistence separate from transient session/media state.
export function persistedSettings(id: CaseId, s: SessionSettings): Partial<SessionSettings> {
  const keys: (keyof SessionSettings)[] = ['apiBase', 'apiKey', 'apiKeyBase'];
  if (id === 'audio-duplex')
    keys.push(
      'preset',
      'inputMode',
      'fileAudioMode',
      'padBefore',
      'padAfter',
      'playbackDelay',
      'playbackPreference',
      'basicHigh',
      'basicLow',
      'contextMaxUnits',
      'textSink',
      'textWindow',
      'binaryDecision',
      'speakThreshold',
      'systemPrompt',
      'recordSession',
      'fileTarget',
      'fileTrim',
      'micTarget',
      'micTrim',
      'monitor',
      'micDevice',
      'speakerDevice',
    );

  const result = Object.fromEntries(keys.map((key) => [key, s[key]]));
  // Custom uploaded audio/segments cannot be reconstructed from a preset ID after reload.
  if (result.preset === 'custom' && id !== 'audio-duplex') delete result.preset;
  result.userOverrides = (s.userOverrides || []).filter((key) => keys.includes(key));
  return result;
}
