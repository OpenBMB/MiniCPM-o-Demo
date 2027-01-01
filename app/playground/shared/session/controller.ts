import {
  startDingDongLoop,
  playAlarmBell,
  playSessionChime,
} from '../../../shared/duplex/lib/queue-chimes.js';
import { openingSilenceWarning, MIC_SPEECH_DB } from '../../../shared/core/mic-policy.js';
import { SessionRecorder } from '../../../shared/duplex/lib/session-recorder.js';
import { SessionVideoRecorder } from '../media/video-recorder.js';
import { RealtimeSession } from '../../../shared/duplex/lib/realtime-session.js';
import { NetworkTrace, tracePageSessionId } from '../../../shared/core/network-trace.js';
import { finalizePlayback, waitForSocketClose } from '../../../shared/core/session-finalization.js';
import { FcRealtimeClient } from '../../../shared/core/realtime-client.js';
import { AudioPlayer } from '../../../shared/core/audio-player.js';
import { resampleAudio } from '../../../shared/core/duplex-utils.js';
import { textFromSteps } from '../../../shared/core/ui-utils.js';
import { withVideoSlot } from '../../../shared/core/system-prefixes.js';
import { OrdinaryLive, ordinaryFile, type InputSource, type MediaChunk } from '../media/ordinary';
import {
  MINICPM_MODEL_ID,
  normalizeMaxSliceNums,
  ordinaryPayload,
  withSystemText,
} from './options';
import { loadConversationPresets, type PresetLoadMode } from './presets';
import { base64 } from '../media/files';
import { BinaryWsMedia } from '../media/binary-ws';
import {
  joinItalianChunks,
  normalizeItalianSpacing,
  normalizeItalianText,
  takeItalianSpeechChunks,
} from './italian';
import {
  applicationUrl,
  apiTarget,
  clientIdentity,
  modelAuthHeaders,
  readJson,
  realtimeProtocols,
  realtimeUrl,
} from './urls';
import { callMcpTool, mcpToolRoutes } from './mcp';
import { publicPath } from '../base-path';
import { WebRtcTransport } from './webrtc';
import {
  emptyView,
  type CaseDefinition,
  type ModelOption,
  type ContentPart,
  type Scene,
  type SceneFactory,
  type SessionSettings,
  type SessionView,
  type CardSnapshot,
  type TimelineItem,
  type ToolOutcome,
  type UnitAction,
  type UnitInput,
  type UnitRecord,
  type SessionCadenceEvent,
} from './types';
import { getLang, t } from '../i18n';
import { screenStream } from '../media/screen-share';
import {
  isSharedAudio,
  openMicrophone,
  releaseMicrophone,
  takePrimedAudio,
  trackAudio,
} from '../media/audio-unlock';

const uid = () =>
  crypto.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
const messageOf = (error: unknown) => {
  // 麦克风 / 摄像头被拒绝时浏览器只给一句「Permission denied」：换成能照着做的提示。
  if ((error as Error)?.name === 'NotAllowedError' || (error as Error)?.name === 'SecurityError')
    return t('没有麦克风或摄像头权限：请在浏览器地址栏左侧的网站设置里允许麦克风（和摄像头），并在手机系统设置里允许浏览器使用麦克风；如果页面提示证书不受信任，请先在手机上安装并信任本机证书（打开 /minicpmo-cert.crt 下载）。');
  const message = explainServiceMessage(error instanceof Error ? error.message : String(error));
  // UC 等浏览器自己改写了麦克风接口：关闭 WebRTC 时只允许摄像头，网页拿不到麦克风，代码绕不过去。
  if (/webrtc is disabled|only camera is supported/i.test(message))
    return t('当前浏览器禁止网页使用麦克风（UC 等浏览器关闭了 WebRTC，只允许摄像头），无法语音对话。请换用 Chrome、Edge、QQ 浏览器或手机自带浏览器打开本页面。');
  return message;
};
const ITALIAN_TTS_TIMEOUT_MS = 15000;
const hasSpeakableItalian = (text: string) => /\p{L}|\p{N}/u.test(text);
const unitFromInput = (id: string) => {
  const match = /^input[_-](\d+)$/i.exec(id);
  return match ? Number(match[1]) : undefined;
};

type PlaybackResult = {
  text?: string;
  audio?: string;
  endTurn?: boolean;
  recvTime?: number;
  metadata?: { unitIndex?: number; inputId?: string; localFrameSeq?: number;
    relatedFrameId?: string; frameType?: string };
};

/** 场景服务返回的技术性报错换成说清楚原因和做法的一句话；其余原样返回。 */
function explainServiceMessage(message: string) {
  // SubAgent 场景服务缺 E2B 沙箱配置时返回「subagent 未配置 A / B，已禁用」。
  const e2b = /subagent 未配置 (.+?)，已禁用/.exec(message);
  if (e2b)
    return t('SubAgent 要在 E2B 沙箱里执行任务，但这台服务没有配置沙箱：缺少 {missing}。在启动服务前设置这些环境变量即可；其他体验不受影响。', { missing: e2b[1] });
  return message;
}

/** Gallery 体验依赖的场景预设目录（场景服务按这些环境变量读取，默认使用随仓库附带的预设）。 */
const PRESET_DIR_ENV: Record<string, string> = {
  board: 'BOARD_CASE_FOLDER',
  subagent: 'SUBAGENT_DATA_ROOT',
  standalone: 'STANDALONE_DATA_ROOT',
};
const PRESET_LABEL: Record<string, string> = { board: '灵感画板', subagent: 'SubAgent', standalone: '外部事件' };
/** 场景预设读不到时返回给用户看的说明；读得到时返回空字符串。 */
function missingPresetData(id: string, defaults: any): string {
  const env = PRESET_DIR_ENV[id];
  if (!env || !defaults) return '';
  const presets = id === 'subagent' ? defaults.subagent_presets : id === 'standalone' ? defaults.standalone_presets : null;
  const missing = id === 'board'
    ? !defaults.default_system?.segments?.length
    : Boolean(presets) && Object.values(presets).length > 0 && Object.values(presets).every((preset: any) => preset?.error);
  if (!missing) return '';
  return t('{agent}需要的场景预设在这台电脑上找不到（默认放在本地目录）。请把场景预设拷到本机，用环境变量 {env} 指向所在目录，然后重启服务。', {
    agent: t(PRESET_LABEL[id]),
    env,
  });
}

/** DOM-independent session store. Desktop and future mobile layouts subscribe to the same state. */
export class SessionController {
  private view = emptyView();
  private listeners = new Set<() => void>();
  private epoch = 0;
  private alive = true;
  private eventNumber = 0;
  private cadenceNumber = 0;
  private lastVoiceAt = 0;
  private cadenceResults = new Set<string>();
  private fcInputByUnit = new Map<number, string>();
  protocolEvents: { id: number; direction: string; event: any; time: string; bytes: number }[] = [];
  private protocolSequence = 0;
  private activeTrace: any = null;
  private lastTrace: any = null;
  private captureEvent(direction: string, event: any) {
    this.captureCadence(direction, event);
    if (/^(client|tx|sent)$/.test(direction)) this.rememberInput(event);
    const bytes = JSON.stringify(event).length * 2;
    const limit = 24 * 1024 * 1024;
    const recorded =
      bytes > limit
        ? { type: event.type, omitted: 'Event exceeds 24 MiB capture limit', originalBytes: bytes }
        : event;
    this.protocolEvents.push({
      id: ++this.protocolSequence,
      direction: /^(client|tx|sent)$/.test(direction) ? 'client' : 'server',
      event: recorded,
      bytes: bytes > limit ? 200 : bytes,
      time: new Date().toISOString(),
    });
    let total = this.protocolEvents.reduce((n, e) => n + e.bytes, 0);
    while (this.protocolEvents.length > 200 || total > limit)
      total -= this.protocolEvents.shift()!.bytes;
    this.update({});
  }
  /** 记录看板所需的低开销时序元数据，不保存音频、视频或文本内容。 */
  private captureCadence(direction: string, event: any) {
    const type = String(event?.type || '');
    const client = /^(client|tx|sent)$/.test(direction);
    if (client) {
      if (type !== 'input.append') return;
      const inputId = String(event.input?.input_id || '');
      this.addCadence('input', 'append', inputId, unitFromInput(inputId));
      return;
    }

    const fc = this.definition.protocol === 'fc';
    const explicitUnit = event?.unit_index;
    const unit = Number.isInteger(explicitUnit) && explicitUnit >= 0 ? explicitUnit : undefined;
    let inputId = String(event?.input_id || '');
    if (fc && type === 'response.unit.started') {
      if (unit !== undefined && inputId) this.fcInputByUnit.set(unit, inputId);
      return;
    }
    const listen = fc
      ? type === 'response.spoken.end' && event.reason === 'listen'
      : type === 'response.listen' || (type === 'response.output.delta' && event.kind === 'listen');
    const speech = fc
      ? type === 'response.spoken.delta' && Boolean(event.audio || textFromSteps(event.steps))
      : (type === 'response.output.delta' &&
          ((event.kind === 'text' && event.text) || (event.kind === 'audio' && event.audio))) ||
        (type === 'response.output_audio.delta' && Boolean(event.text || event.audio));
    if (!listen && !speech) return;
    if (fc && !inputId && unit !== undefined) inputId = this.fcInputByUnit.get(unit) || '';
    if (!fc && !inputId) inputId = String(event?.event_id || '');
    const identity = fc && unit !== undefined ? `unit:${unit}` : inputId;
    if (!identity || this.cadenceResults.has(identity)) return;
    this.cadenceResults.add(identity);
    this.addCadence('result', listen ? 'Listen' : t('收到结果'), inputId, unit ?? unitFromInput(inputId));
  }
  private addCadence(
    kind: SessionCadenceEvent['kind'],
    label: string,
    inputId: string,
    unitIndex?: number,
  ) {
    const item: SessionCadenceEvent = {
      id: ++this.cadenceNumber,
      kind,
      at: Date.now(),
      unitIndex,
      inputId: inputId || undefined,
      label,
    };
    this.update({ cadence: [...this.view.cadence, item].slice(-20000) });
  }
  private newNetworkTrace(upload = true) {
    return new (NetworkTrace as any)({
      pageSessionId: tracePageSessionId(),
      uploadUrl:
        !upload || import.meta.env.VITE_CLIENT_TRACE_UPLOAD === '0'
          ? ''
          : publicPath('/api/diagnostics/client-trace'),
    });
  }
  private teardown: Promise<unknown> = Promise.resolve();
  private closePlayback(
    player: any,
    trace: any,
    transportClosed: Promise<unknown> = Promise.resolve(),
    drain = false,
  ) {
    return finalizePlayback({
      player,
      trace,
      transportClosed,
      drain,
      keepContext: isSharedAudio(player?.ctx),
    });
  }
  get networkTrace() {
    return this.activeTrace || this.lastTrace;
  }
  async downloadNetworkTrace() {
    await this.teardown;
    if (this.networkTrace?.finalized) await this.networkTrace.finalize();
    const payload = this.networkTrace?.export?.();
    if (!payload) return false;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `o5-network-trace-${payload.api_session_id || payload.trace_id}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  private latestSettings?: SessionSettings;
  private queueTimer?: ReturnType<typeof setInterval>;
  private stopQueueChime?: () => void;
  private queueUpdate(queue: any) {
    clearInterval(this.queueTimer);
    if (!queue) {
      this.stopQueueChime?.();
      this.stopQueueChime = undefined;
      return;
    }
    const until = Date.now() + Number(queue.estimated_wait_s || 0) * 1000;
    const render = () => {
      const wait = Math.ceil((until - Date.now()) / 1000);
      this.update({
        phase: 'queued',
        detail: `${queue.position != null ? t('排队第 {n} 位', { n: queue.position }) : t('等待接入')}${queue.estimated_wait_s != null ? (wait >= 0 ? t(' · 预计 {s} 秒', { s: wait }) : t(' · 超出预计 {s} 秒', { s: -wait })) : ''}`,
      });
    };
    render();
    this.queueTimer = setInterval(render, 1000);
    if (this.definition.protocol === 'ordinary' && queue.position === 1 && !this.stopQueueChime)
      this.stopQueueChime = startDingDongLoop();
  }
  private userState(): NonNullable<UnitRecord['user']> {
    if (this.view.paused) return 'paused';
    if (this.view.muted) return 'muted';
    return Date.now() - this.lastVoiceAt < 800 ? 'speaking' : 'idle';
  }
  private micLevel(value: number) {
    const level = this.view.muted ? 0 : value;
    const db = Math.max(-50, level > 0 ? 20 * Math.log10(level) : -50);
    if (db >= MIC_SPEECH_DB) {
      this.lastVoiceAt = Date.now();
      // 进行中的 Unit 期间听到人声：记为用户在说话
      const running = [...this.view.units].reverse().find((unit) => !unit.committed);
      if (running && running.user === 'idle')
        this.patchUnit(running.index, (unit) => ({ ...unit, user: 'speaking' }));
    }
    const peak = Math.max(this.view.metrics.micPeak ?? -50, db);
    const speechSeen = this.view.metrics.micSpeechSeen || db >= MIC_SPEECH_DB;
    const started = this.view.metrics.micStarted || Date.now();
    const warning = openingSilenceWarning({
      micLiveState: 'live',
      speechSeen,
      waitedMs: Date.now() - started,
      peakDb: peak,
    });
    this.update({
      micLevel: level,
      metrics: {
        ...this.view.metrics,
        micDb: db,
        micPeak: peak,
        micSpeechSeen: speechSeen,
        micStarted: started,
        micWarning: warning.visible ? warning.text : '',
      },
    });
  }
  private currentSpeech = '';
  private currentSpeechRaw = '';
  private currentSpeechDisplay = '';
  private recorder: any = null;
  private downloadCameraRecording = false;
  private recordingBlob: Blob | null = null;
  recordingExtension = 'wav';
  private input: InputSource | null = null;
  private readyInput?: () => Promise<void>;
  private ordinary: any = null;
  private binaryMedia: BinaryWsMedia | null = null;
  private fc: any = null;
  private mcpTools: Awaited<ReturnType<typeof mcpToolRoutes>> = new Map();
  private mcpCalls = new Set<string>();
  private fileFinishing = false;
  private pendingSceneSends: { epoch: number; method: string; args: any[] }[] = [];
  private sceneClient(epoch: number) {
    if (!this.alive || this.epoch !== epoch || !this.fc) return null;
    const current = this.fc;
    return new Proxy(current, {
      get: (_target, key: string) => {
        if (key === 'sendToolResult' || key === 'sendStandaloneEvent')
          return (...args: any[]) => {
            if (!this.alive || epoch !== this.epoch) return;
            if (this.fc?.ready) this.fc[key](...args);
            else this.pendingSceneSends.push({ epoch, method: key, args });
          };
        const value = this.fc?.[key];
        return typeof value === 'function' ? value.bind(this.fc) : value;
      },
    });
  }
  resetFcPart(settings: SessionSettings, part: 'system' | 'tts') {
    const presets = this.scene?.buildQuickSettings?.(this.defaults || {});
    const selected = presets?.has(settings.preset)
      ? settings.preset
      : this.scene?.fallbackQuickSetting;
    const value = presets?.get(selected || '');
    if (!value) throw new Error(t('当前场景没有可恢复的预设，请先加载配置。'));
    if (part === 'tts') return {};
    return {
      segmentsJson: JSON.stringify(value.segments || [], null, 2),
      toolsJson: JSON.stringify(
        this.scene?.tools?.(this.defaults || {}, selected) || [],
        null,
        2,
      ),
      preset: selected,
    };
  }
  private player: any = null;
  private italianSpeechBuffer = '';
  private italianSpeechTimer?: ReturnType<typeof setTimeout>;
  private italianSpeechAbort?: AbortController;
  private italianSpeechQueue: Promise<void> = Promise.resolve();
  private italianSpeechGeneration = 0;
  private italianSpeechPending = 0;
  private italianModelEnded = false;
  private useItalianSpeech() {
    return getLang() === 'it';
  }
  private resetItalianSpeech() {
    this.italianSpeechGeneration++;
    clearTimeout(this.italianSpeechTimer);
    this.italianSpeechTimer = undefined;
    this.italianSpeechBuffer = '';
    this.italianSpeechAbort?.abort();
    this.italianSpeechAbort = undefined;
    this.italianSpeechQueue = Promise.resolve();
    this.italianSpeechPending = 0;
    this.italianModelEnded = false;
  }
  private queueItalianSpeech(text: string) {
    if (!text) return;
    // Restore missing word spaces between streamed fragments, then fix
    // punctuation spacing so clause boundaries stay detectable.
    const joined = normalizeItalianSpacing(
      joinItalianChunks(this.italianSpeechBuffer, text),
    );
    const { chunks, rest } = takeItalianSpeechChunks(joined);
    this.italianSpeechBuffer = rest;
    for (const chunk of chunks) {
      this.enqueueItalianSpeech(normalizeItalianText(chunk, { complete: true }));
    }
    clearTimeout(this.italianSpeechTimer);
    this.italianSpeechTimer = undefined;
    if (this.italianSpeechBuffer)
      this.italianSpeechTimer = setTimeout(() => this.flushItalianSpeech(), 2500);
  }
  private flushItalianSpeech() {
    clearTimeout(this.italianSpeechTimer);
    this.italianSpeechTimer = undefined;
    const text = normalizeItalianText(this.italianSpeechBuffer.trim(), { complete: true });
    this.italianSpeechBuffer = '';
    this.enqueueItalianSpeech(text);
  }
  private maybeEndItalianTurn() {
    // Keep the player's turn open while the model is still streaming text so
    // later TTS chunks continue the same playback timeline without paying the
    // initial playback delay again between phrases.
    if (!this.italianModelEnded) return;
    if (
      this.italianSpeechBuffer.trim() ||
      this.italianSpeechTimer ||
      this.italianSpeechAbort ||
      this.italianSpeechPending > 0
    )
      return;
    if (this.player?.turnActive) this.player.endTurn();
  }
  private async requestItalianSpeech(
    text: string,
    generation: number,
    player: any,
  ): Promise<ArrayBuffer | null> {
    const abort = new AbortController();
    this.italianSpeechAbort = abort;
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (
          generation !== this.italianSpeechGeneration ||
          player !== this.player ||
          abort.signal.aborted
        )
          return null;
        const attemptAbort = new AbortController();
        const onAbort = () => attemptAbort.abort();
        abort.signal.addEventListener('abort', onAbort, { once: true });
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          attemptAbort.abort();
        }, ITALIAN_TTS_TIMEOUT_MS);
        try {
          const response = await fetch(publicPath('/api/demos/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text }),
            signal: attemptAbort.signal,
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return await response.arrayBuffer();
        } catch (error) {
          if (generation !== this.italianSpeechGeneration || abort.signal.aborted) return null;
          const message = (error as Error)?.message ?? '';
          const status = Number(/^HTTP (\d+)$/.exec(message)?.[1] ?? 0);
          const retryable = timedOut || error instanceof TypeError
            || message === 'TTS request timed out' || status === 429 || status >= 500;
          if (!retryable) throw error;
          if (attempt === 0) continue;
          throw new Error(timedOut ? 'TTS request timed out' : message || 'TTS request failed');
        } finally {
          clearTimeout(timer);
          abort.signal.removeEventListener('abort', onAbort);
        }
      }
      return null;
    } finally {
      if (this.italianSpeechAbort === abort) this.italianSpeechAbort = undefined;
    }
  }
  private enqueueItalianSpeech(text: string) {
    const player = this.player;
    if (!text || !player || !hasSpeakableItalian(text)) return;
    const generation = this.italianSpeechGeneration;
    this.italianSpeechPending++;
    this.italianSpeechQueue = this.italianSpeechQueue.then(async () => {
      try {
        if (generation !== this.italianSpeechGeneration || player !== this.player) return;
        const wav = await this.requestItalianSpeech(text, generation, player);
        if (!wav) return;
        if (generation !== this.italianSpeechGeneration || player !== this.player || !player.ctx) return;
        const decoded = await player.ctx.decodeAudioData(wav);
        if (generation !== this.italianSpeechGeneration || player !== this.player || !player.ctx) return;
        const pcm = new Float32Array(resampleAudio(decoded.getChannelData(0), decoded.sampleRate, 24000));
        if (!player.turnActive) player.beginTurn();
        player.playChunk(base64(pcm.buffer), performance.now(), {});
        // KittenTTS runs locally, so skip the network jitter delay and start
        // the first buffered phrase right away.
        player.startPending?.();
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError' && generation === this.italianSpeechGeneration)
          this.log('TTS', messageOf(error));
      } finally {
        if (generation === this.italianSpeechGeneration) {
          this.italianSpeechPending = Math.max(0, this.italianSpeechPending - 1);
          this.maybeEndItalianTurn();
        }
      }
    });
  }
  /** Optional local playback policy. The duplex uplink and event history stay intact. */
  acceptPlayback?: (event: { unit_index: number }) => boolean;
  interruptPlayback() {
    if (!this.player || this.view.muted || this.view.paused) return false;
    const ttsPending = Boolean(
      this.italianSpeechBuffer ||
      this.italianSpeechTimer ||
      this.italianSpeechAbort ||
      this.italianSpeechPending > 0,
    );
    const pending = this.player.nextTime > this.player.ctx?.currentTime;
    if (!pending && !this.player.turnActive && !ttsPending && this.view.phase !== 'speaking') return false;
    this.resetItalianSpeech();
    this.player.interrupt();
    this.speech('', true);
    this.update({ phase: 'listening' });
    return true;
  }
  private preparedMicrophone: MediaStream | null = null;
  private preparedCamera: { stream: MediaStream; video: HTMLVideoElement; owned: boolean } | null = null;
  private scene: Scene | null = null;
  private sceneFactory: SceneFactory | null = null;
  private stage: HTMLElement | null = null;
  private fcTimer?: ReturnType<typeof setTimeout>;
  private fetchAbort?: AbortController;
  defaults: any = null;
  models: ModelOption[] = [{ id: MINICPM_MODEL_ID, object: 'model', name: MINICPM_MODEL_ID }];
  modelsBase = '';
  modelLoading = false;
  modelError = '';
  onDraft?: (text: string) => void;
  onSettings?: (patch: Partial<SessionSettings>) => void;
  presets: { id: string; label: string; description?: string }[] = [];
  constructor(
    readonly definition: CaseDefinition,
    private options: { native?: boolean; mobile?: boolean; renderedAudioUploadUrl?: string } = {},
  ) {}

  get supportsIOSAudioCompatibility() {
    return Boolean(
      this.options.native &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)),
    );
  }
  snapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(patch: Partial<SessionView>) {
    if (!this.alive) return;
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private log(type: string, text: string) {
    this.update({
      events: [
        ...this.view.events.slice(-149),
        {
          id: ++this.eventNumber,
          type,
          text: text.slice(0, 1600),
          time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        },
      ],
    });
  }
  updateSettings(settings: SessionSettings) {
    const previous = this.latestSettings;
    this.latestSettings = settings;
    if (previous && previous.apiBase !== settings.apiBase) {
      this.update({ sessionId: '' });
    } else if (previous && previous.modelId !== settings.modelId && !this.busy) {
      this.update({ sessionId: '' });
    }
    if (this.busy) this.input?.updateMixer?.(settings);
    if (this.busy && previous && previous.speakerDevice !== settings.speakerDevice) {
      const ctx = this.player?.ctx;
      const epoch = this.epoch;
      void (async () => {
        if (ctx?.setSinkId) await ctx.setSinkId(settings.speakerDevice || '');
        else if (settings.speakerDevice)
          throw new Error(t('此浏览器不支持选择扬声器，请使用系统默认。'));
        await this.input?.setSpeaker?.(settings.speakerDevice);
      })().catch((error) => {
        if (epoch === this.epoch) this.setError(error);
      });
    }
  }
  customSettings(patch: Partial<SessionSettings>) {
    const tools =
      this.definition.protocol === 'fc'
        ? this.scene?.tools?.(this.defaults || {}, this.scene?.fallbackQuickSetting)
        : undefined;
    return {
      ...patch,
      preset: 'custom',
      ...(tools ? { toolsJson: JSON.stringify(tools, null, 2) } : {}),
    };
  }
  setError(error: unknown) {
    this.update({ error: messageOf(error) });
  }
  dismissError() {
    this.update({ error: '' });
  }
  dismissSceneNotice() {
    this.update({ sceneNotice: '' });
  }
  get busy() {
    return !['idle', 'error'].includes(this.view.phase);
  }
  /** 模型固定为 MiniCPM-o-5.5，不再请求模型目录。 */
  modelsReady(settings: SessionSettings) {
    if (settings.modelId !== MINICPM_MODEL_ID) return false;
    try {
      apiTarget(settings.apiBase);
      return true;
    } catch {
      return false;
    }
  }
  /** Remove characters from the tail of the current reply's timeline fragments. */
  private trimSpeechTimelineTail(speechId: string, count: number) {
    if (count <= 0) return;
    const updated = [...this.view.timeline];
    let remaining = count;
    let changed = false;
    for (let index = updated.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const item = updated[index];
      if (item.kind !== 'speech' || item.speechId !== speechId || !item.text) continue;
      const remove = Math.min(item.text.length, remaining);
      updated[index] = { ...item, text: item.text.slice(0, item.text.length - remove) };
      remaining -= remove;
      changed = true;
    }
    if (changed) this.update({ timeline: updated });
  }
  private speech(text: string, final = false, unitIndex?: number, inputId?: string) {
    if (!text && !final) return;
    const italian = this.useItalianSpeech();
    if (!this.currentSpeech && text) {
      this.currentSpeech = uid();
      this.currentSpeechRaw = '';
      this.currentSpeechDisplay = '';
      this.update({
        messages: [
          ...this.view.messages,
          { id: this.currentSpeech, role: 'assistant', text: '', pending: true },
        ],
      });
    }
    const id = this.currentSpeech;
    let timelineText = text;
    if (id) {
      if (italian) {
        this.currentSpeechRaw = joinItalianChunks(this.currentSpeechRaw, text);
        // Normalize the full reply so words/numbers split across model chunks
        // are still handled, then emit only the incremental delta to timeline.
        const normalized = normalizeItalianText(this.currentSpeechRaw, { complete: final });
        this.update({
          messages: this.view.messages.map((m) =>
            m.id === id ? { ...m, text: normalized.trim(), pending: !final } : m,
          ),
        });
        const previous = this.currentSpeechDisplay;
        let common = 0;
        const maxCommon = Math.min(previous.length, normalized.length);
        while (common < maxCommon && previous[common] === normalized[common]) common += 1;
        if (common < previous.length) this.trimSpeechTimelineTail(id, previous.length - common);
        timelineText = normalized.slice(common);
        this.currentSpeechDisplay = normalized;
      } else {
        this.update({
          messages: this.view.messages.map((m) =>
            m.id === id ? { ...m, text: m.text + text, pending: !final } : m,
          ),
        });
      }
    }
    if (final) {
      this.currentSpeech = '';
      this.currentSpeechRaw = '';
      this.currentSpeechDisplay = '';
    }
    this.appendTimeline('speech', timelineText, final, unitIndex, id, inputId);
  }
  private playResult(player: any, recorder: any, result: PlaybackResult, active: boolean) {
    const { text, audio, endTurn, recvTime, metadata } = result;
    const italian = this.useItalianSpeech();
    if (endTurn) {
      if (italian && active) {
        this.italianModelEnded = true;
        this.flushItalianSpeech();
        this.maybeEndItalianTurn();
      } else {
        if (italian) this.resetItalianSpeech();
        player.endTurn();
      }
      recorder?.finalizeSubtitle?.();
      if (active) {
        this.speech('', true);
        this.update({ phase: 'listening' });
      }
      return;
    }
    if (text) {
      recorder?.addSubtitleUnit?.(text);
      if (active) {
        this.speech(text, false, metadata?.unitIndex, metadata?.inputId);
        if (italian) {
          this.italianModelEnded = false;
          this.queueItalianSpeech(text);
        }
      }
    }
    if (audio && !italian) {
      if (!player.turnActive) player.beginTurn();
      player.playChunk(audio, recvTime, metadata);
    }
    if (active && (text || (!italian && audio))) this.update({ phase: 'speaking' });
  }
  /** 往文本区追加文字：接在同类、还没封口的上一条后面，否则另起一条。 */
  private appendTimeline(
    kind: 'speech' | 'think',
    text: string,
    seal = false,
    unitIndex?: number,
    speechId?: string,
    inputId?: string,
  ) {
    const items = this.view.timeline;
    const last = items[items.length - 1];
    const sameSpeechUnit =
      kind !== 'speech' ||
      last?.kind !== 'speech' ||
      (inputId && last.inputId
        ? inputId === last.inputId
        : unitIndex === undefined || last.unitIndex === undefined || last.unitIndex === unitIndex);
    if (last?.kind === kind && last.open && sameSpeechUnit) {
      if (text || seal)
        this.update({
          timeline: [
            ...items.slice(0, -1),
            {
              ...last,
              text: last.text + text,
              open: !seal,
              ...(kind === 'speech' && unitIndex !== undefined ? { unitIndex } : {}),
              ...(kind === 'speech' && speechId ? { speechId } : {}),
              ...(kind === 'speech' && inputId ? { inputId } : {}),
            },
          ],
        });
    } else if (text) {
      const nextItems =
        last?.kind === kind && last.open && !sameSpeechUnit
          ? [...items.slice(0, -1), { ...last, open: false }]
          : items;
      const id = uid();
      this.update({
        timeline: [
          ...nextItems,
          {
            id,
            kind,
            text,
            open: !seal,
            ...(kind === 'speech' && unitIndex !== undefined ? { unitIndex } : {}),
            ...(kind === 'speech' && speechId ? { speechId } : {}),
            ...(kind === 'speech' && inputId ? { inputId } : {}),
          },
        ],
      });
    }
  }
  /** 把轻微播放空洞插在两段文字之间；严重空洞只保留顶部状态提示，避免污染正文。 */
  private appendAudioGap(gapMs: number, unitIndex?: number, inputId?: string) {
    if (!Number.isFinite(gapMs) || gapMs <= 10 || gapMs >= 500) return;
    const items = this.view.timeline;
    // The audio chunk is often received after its text delta. Insert the marker
    // before that Unit's speech item instead of appending it at the timeline tail.
    let targetIndex = -1;
    if (unitIndex !== undefined || inputId) {
      // Use the latest fragment for this Unit: tool output can temporarily sit
      // between two spoken deltas belonging to the same Unit.
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (
          item.kind === 'speech' &&
          (inputId && item.inputId ? item.inputId === inputId : unitIndex !== undefined && item.unitIndex === unitIndex)
        ) {
          targetIndex = index;
          break;
        }
      }
    }
    if (targetIndex >= 0) {
      const previous = items[targetIndex - 1];
      if (previous?.kind === 'audio_gap' && previous.unitIndex === unitIndex && previous.inputId === inputId) return;
      this.update({
        timeline: [
          ...items.slice(0, targetIndex),
          { id: uid(), kind: 'audio_gap', gapMs, severity: 'warning', unitIndex, inputId },
          ...items.slice(targetIndex),
        ],
      });
      return;
    }
    const last = items[items.length - 1];
    const closed =
      last?.kind === 'speech' && last.open
        ? [...items.slice(0, -1), { ...last, open: false }]
        : items;
    this.update({
      timeline: [
        ...closed,
        { id: uid(), kind: 'audio_gap', gapMs, severity: 'warning', unitIndex, inputId },
      ],
    });
  }
  private sealTimeline(kind: 'speech' | 'think') {
    const items = this.view.timeline;
    const last = items[items.length - 1];
    if (last?.kind === kind && last.open)
      this.update({ timeline: [...items.slice(0, -1), { ...last, open: false }] });
  }
  private updateTool(callId: string, patch: Partial<Extract<TimelineItem, { kind: 'tool' }>>) {
    const items = this.view.timeline;
    if (!items.some((item) => item.kind === 'tool' && item.callId === callId)) {
      this.update({
        timeline: [
          ...items.map((item) =>
            (item.kind === 'speech' || item.kind === 'think') && item.open
              ? { ...item, open: false }
              : item,
          ),
          { id: uid(), kind: 'tool', callId, name: '', args: {}, status: 'calling', ...patch },
        ],
      });
      return;
    }
    this.update({
      timeline: items.map((item) =>
        item.kind === 'tool' && item.callId === callId ? { ...item, ...patch } : item,
      ),
    });
  }
  // ---------------------------------------------------------------- 逐 Unit 的裸输出
  /** 已发出、还没被某个 Unit 消费的工具结果 / 外部事件，按 id 暂存，等 unit.started 回执时归到那个 Unit。 */
  private pendingInputs = new Map<string, UnitInput>();
  private rememberInput(event: any) {
    if (event?.type === 'input.tool_result') {
      const id = String(event.tool_call_id || '');
      const call = this.view.timeline.find((item) => item.kind === 'tool' && item.callId === id);
      this.pendingInputs.set(id, {
        kind: 'tool_result',
        id,
        name: call?.kind === 'tool' ? call.name : undefined,
        text: String(event.content ?? ''),
      });
    } else if (event?.type === 'input.standalone_event') {
      const id = String(event.event_id || uid());
      this.pendingInputs.set(id, { kind: 'event', id, text: String(event.content ?? '') });
    }
  }
  // 普通双工（不开卡片制作）的逐 Unit 记录：协议里没有 unit.started 这类事件，
  // 按每条结果带的 unit_index（没有时用 input_id 对回去）攒出来，给会话区左边的 Unit 刻度用。
  private ordinaryInputUnits = new Map<string, number>();
  private ordinarySawIndex = false;
  private ordinaryUnit(msg: any) {
    const type = String(msg?.type || '');
    const kind = String(msg?.kind || '');
    const listen = type === 'response.listen' || (type === 'response.output.delta' && kind === 'listen');
    const speaking =
      type === 'response.output_audio.delta' ||
      (type === 'response.output.delta' && (kind === 'text' || kind === 'audio'));
    const finalized = type === 'response.metrics' && Boolean(msg.unit_finalized);
    if (!listen && !speaking && !finalized) return;
    const inputId = String(msg.input_id || '');
    let index = Number.isInteger(msg.unit_index) ? Number(msg.unit_index) : NaN;
    if (Number.isFinite(index)) {
      this.ordinarySawIndex = true;
      if (inputId) this.ordinaryInputUnits.set(inputId, index);
    } else if (inputId) {
      const mapped = this.ordinaryInputUnits.get(inputId);
      const suffix = inputId.match(/(\d+)$/);
      // 只有 input_id 时：先查之前对上的号；从没见过 unit_index 才直接用 input_id 的序号。
      index = mapped ?? (!this.ordinarySawIndex && suffix ? Number(suffix[1]) : NaN);
    }
    if (!Number.isFinite(index)) return;
    // 新的 Unit 开始了，之前还没收尾的都算结束。
    if (!this.view.units.some((unit) => unit.index === index) && this.view.units.some((unit) => !unit.committed && unit.index < index))
      this.update({ units: this.view.units.map((unit) => (unit.index < index ? { ...unit, committed: true } : unit)) });
    const text =
      type === 'response.output_audio.delta' || (type === 'response.output.delta' && kind === 'text')
        ? String(msg.text || '')
        : '';
    this.patchUnit(index, (unit) => ({
      ...unit,
      spoken: this.useItalianSpeech() ? joinItalianChunks(unit.spoken, text) : unit.spoken + text,
      // listen 只在这个 Unit 还没说话时记；说话的 Unit 结束一轮记 turn_eos，否则记 slot_end（卡片上只显示 speak）
      spokenReason: listen
        ? unit.spoken || (unit.spokenReason && unit.spokenReason !== 'listen') ? unit.spokenReason : 'listen'
        : speaking
          ? msg.end_of_turn || unit.spokenReason === 'turn_eos' ? 'turn_eos' : 'slot_end'
          : unit.spokenReason,
      committed: unit.committed || listen || finalized,
    }));
  }
  /** 改某个 Unit 的记录；没有就新建（事件偶尔会早于 unit.started 到）。 */
  private patchUnit(index: number, change: (unit: UnitRecord) => UnitRecord) {
    const units = this.view.units;
    const at = units.findIndex((unit) => unit.index === index);
    const base: UnitRecord =
      at >= 0
        ? units[at]
        : {
            index,
            inputs: [],
            spoken: '',
            actions: [],
            committed: false,
            startedAt: Date.now(),
            user: this.userState(),
          };
    const next = change(base);
    if (at >= 0) this.update({ units: [...units.slice(0, at), next, ...units.slice(at + 1)] });
    else this.update({ units: [...units, next].sort((a, b) => a.index - b.index) });
  }
  /** 往某个 Unit 的 non-spoken 槽追加：接在同一段（同 callId / 同类且未结束）后面，否则另起一段。 */
  private patchAction(
    index: number,
    kind: UnitAction['kind'],
    callId: string | undefined,
    change: (action: UnitAction) => UnitAction,
    begin = false,
  ) {
    this.patchUnit(index, (unit) => {
      const actions = unit.actions;
      const at = begin
        ? -1
        : actions.findIndex(
            (action) =>
              action.kind === kind &&
              !action.done &&
              (kind === 'think' || action.callId === callId),
          );
      if (at >= 0)
        return {
          ...unit,
          actions: [...actions.slice(0, at), change(actions[at]), ...actions.slice(at + 1)],
        };
      // 这个 Unit 里还没有这一段：要么刚开始，要么是从上一个 Unit 延续过来的。
      const continued =
        !begin &&
        this.view.units.some(
          (other) =>
            other.index < index &&
            other.actions.some(
              (action) =>
                action.kind === kind &&
                (kind === 'think' || action.callId === callId) &&
                !action.done,
            ),
        );
      return {
        ...unit,
        actions: [...actions, change({ kind, callId, text: '', continued, done: false })],
      };
    });
  }
  /** 把每条下行事件归到它的 Unit：输入事件、说出的话、思考与工具调用。 */
  private unitEvent(event: any) {
    const index = Number(event.unit_index);
    if (!Number.isInteger(index) || index < 0) return;
    const type = String(event.type || '');
    const callId = event.tool_call_id ? String(event.tool_call_id) : undefined;
    switch (type) {
      case 'response.unit.started': {
        const inputs: UnitInput[] = [];
        for (const item of event.tool_events || []) {
          if (item.type && item.type !== 'tool_result') continue;
          const id = String(item.tool_call_id || '');
          inputs.push(
            this.pendingInputs.get(id) || {
              kind: 'tool_result',
              id,
              text: String(item.content ?? ''),
            },
          );
          this.pendingInputs.delete(id);
        }
        for (const item of event.standalone_events || []) {
          const id = String(item.event_id || '');
          inputs.push(
            this.pendingInputs.get(id) || { kind: 'event', id, text: String(item.content ?? '') },
          );
          this.pendingInputs.delete(id);
        }
        this.patchUnit(index, (unit) => ({ ...unit, inputs: [...unit.inputs, ...inputs] }));
        break;
      }
      case 'response.spoken.delta': {
        const text = textFromSteps(event.steps);
        if (text)
          this.patchUnit(index, (unit) => ({
            ...unit,
            spoken: this.useItalianSpeech() ? joinItalianChunks(unit.spoken, text) : unit.spoken + text,
          }));
        break;
      }
      case 'response.spoken.end':
        // 这条事件带的 full_text 是整句话（跨多个 Unit 累计的），不是这个 Unit 自己说的，所以不往里填。
        this.patchUnit(index, (unit) => ({ ...unit, spokenReason: String(event.reason || '') }));
        break;
      case 'response.think.begin':
        this.patchAction(index, 'think', undefined, (action) => action, true);
        break;
      case 'response.think.delta': {
        const text = textFromSteps(event.steps);
        this.patchAction(index, 'think', undefined, (action) => ({
          ...action,
          text: action.text + text,
        }));
        break;
      }
      case 'response.think.end':
        this.patchAction(index, 'think', undefined, (action) => ({ ...action, done: true }));
        break;
      case 'response.tool_call.begin':
        this.patchAction(
          index,
          'tool_call',
          callId,
          (action) => ({ ...action, name: event.call?.name || action.name }),
          true,
        );
        break;
      case 'response.tool_call.delta': {
        const text = textFromSteps(event.steps);
        this.patchAction(index, 'tool_call', callId, (action) => ({
          ...action,
          text: action.text + text,
        }));
        break;
      }
      case 'response.tool_call.done': {
        const name = event.call?.name || '';
        this.patchAction(index, 'tool_call', callId, (action) => ({
          ...action,
          name: name || action.name,
          done: true,
          ...(event.error ? { error: String(event.error) } : {}),
        }));
        // 工具名要到 done 才知道：补到前面几个 Unit 里同一次调用的片段上。
        if (name && callId)
          this.update({
            units: this.view.units.map((unit) => ({
              ...unit,
              actions: unit.actions.map((action) =>
                action.kind === 'tool_call' && action.callId === callId && !action.name
                  ? { ...action, name }
                  : action,
              ),
            })),
          });
        break;
      }
      case 'response.non_spoken.end':
        this.patchUnit(index, (unit) => ({ ...unit, actionReason: String(event.reason || '') }));
        break;
      case 'response.unit.committed':
        this.patchUnit(index, (unit) => ({ ...unit, committed: true }));
        break;
    }
  }
  /** 网关到了单次会话的时长上限，自动结束了会话。 */
  private timeoutNotice() {
    this.update({
      timeline: [
        ...this.view.timeline.map((item) =>
          (item.kind === 'speech' || item.kind === 'think') && item.open
            ? { ...item, open: false }
            : item,
        ),
        { id: uid(), kind: 'notice', text: t('会话已到时长上限，已结束。') },
      ],
    });
  }
  /** 当前会话展示过的卡片，存进会话记录。 */
  sceneCards(): CardSnapshot | undefined {
    return this.scene?.cards?.();
  }
  sceneArchive(): unknown {
    return this.scene?.archive?.();
  }
  /** 文本区点了某次展示卡片：让卡片区切到那张。 */
  focusCard(toolCallId: string) {
    this.scene?.focusCard?.(toolCallId);
  }
  private async sceneSetup(settings: SessionSettings, activeEpoch = this.epoch) {
    if (!this.sceneFactory || !this.stage) return;
    const element = document.createElement('div');
    element.className = 'stage';
    this.scene?.dispose?.();
    this.stage.replaceChildren(element);
    const root = applicationUrl(settings.gallery, `/api/demos/${this.definition.id}`);
    const assets = applicationUrl(settings.gallery, `/demos/${this.definition.id}/web`);
    this.scene = this.sceneFactory.create({
      stageEl: element,
      demoId: this.definition.id,
      getClient: () => this.sceneClient(activeEpoch),
      api: { base: root, url: (path) => `${root}/${path.replace(/^\//, '')}` },
      assets: { base: assets, url: (path) => `${assets}/${path.replace(/^\//, '')}` },
      shell: {
        setDraft: (text) => this.onDraft?.(text),
        setNotice: (raw) => {
          const text = raw ? explainServiceMessage(raw) : raw;
          if (this.epoch === activeEpoch && this.view.sceneNotice !== text)
            this.update({ sceneNotice: text });
        },
        setStatus: (text) => {
          if (this.epoch === activeEpoch) this.update({ detail: text });
        },
        setCardVisible: (visible: boolean) => {
          if (this.epoch === activeEpoch && this.view.cardVisible !== visible)
            this.update({ cardVisible: visible });
        },
      },
    });
    this.scene.render();
    // 预设建不起来（比如场景预设缺失）时这里不报错，由 loadPreset 统一说明原因。
    if (this.defaults) {
      try {
        this.scene.buildQuickSettings?.(this.defaults);
      } catch {
        /* reported by loadPreset */
      }
    }
  }
  async mountScene(stage: HTMLElement, factory: SceneFactory, settings: SessionSettings) {
    this.stage = stage;
    this.sceneFactory = factory;
    await this.sceneSetup(settings);
    this.presets = this.scene?.presetOptions || [];
  }
  unmountScene() {
    this.scene?.dispose?.();
    this.scene = null;
    this.stage = null;
  }
  async loadPreset(
    settings: SessionSettings,
    preset?: string,
    mode: PresetLoadMode = 'preset',
  ): Promise<Partial<SessionSettings>> {
    this.update({ configLoading: true });
    const result = this.readPreset(settings, preset, mode);
    const request = this.fetchAbort;
    try {
      return await result;
    } finally {
      if (this.fetchAbort === request) this.update({ configLoading: false });
    }
  }
  private async readPreset(
    settings: SessionSettings,
    preset?: string,
    mode: PresetLoadMode = 'preset',
  ): Promise<Partial<SessionSettings>> {
    this.fetchAbort?.abort();
    const abort = new AbortController();
    this.fetchAbort = abort;
    if (this.definition.protocol !== 'fc') {
      const result = await loadConversationPresets(
        settings,
        this.definition.id,
        preset,
        abort.signal,
        mode,
      );
      if (abort.signal.aborted || !this.alive) return {};
      this.presets = result.options;
      this.defaults = result.config;
      this.dismissError();
      if (abort.signal.aborted || !this.alive) return {};
      this.log(t('配置'), t('已加载应用提供的体验配置与预设'));
      return { ...result.patch, configReady: true };
    }
    const defaults = await readJson(
      applicationUrl(settings.gallery, `/api/demos/${this.definition.id}/defaults`),
      abort.signal,
    );
    if (abort.signal.aborted || !this.alive) return {};
    this.defaults = defaults;
    await this.sceneSetup(settings);
    if (abort.signal.aborted || !this.alive) return {};
    // 灵感画板 / SubAgent / 外部事件的系统提示词取自场景预设目录；目录在这台电脑上不存在时，说清楚缺什么、怎么补。
    const missingData = missingPresetData(this.definition.id, defaults);
    if (missingData) throw new Error(missingData);
    const presets = this.scene?.buildQuickSettings?.(defaults);
    this.presets = this.scene?.presetOptions || [];
    const selected =
      preset && preset !== 'custom'
        ? preset
        : presets?.has(defaults.default_quick_setting)
          ? defaults.default_quick_setting
          : this.scene?.fallbackQuickSetting || this.presets[0]?.id || '';
    const value = presets?.get(selected);
    if (!value && this.presets.length)
      throw new Error(t('工具服务尚未配置这个预设，请选择可用预设或检查服务配置。'));
    const tools = this.scene?.tools?.(defaults, selected) || defaults.system?.tools || [];
    const segments = value?.segments || defaults.system?.segments || [];
    if (abort.signal.aborted || !this.alive) return {};
    this.log(t('配置'), t('已从工具服务读取场景预设'));
    return {
      configReady: true,
      preset: selected,
      segmentsJson: JSON.stringify(segments, null, 2),
      toolsJson: JSON.stringify(tools, null, 2),
    };
  }
  private sessionFacts(event: any) {
    this.update({
      sessionId: event.session_id || '',
      model: event.model?.profile_id || event.model_id || this.view.model,
      modelIdentity: event.model || {},
      modelSource: event.model ? 'session' : 'unavailable',
      effectiveConfig: event.session_config || {},
      configSource: event.session_config ? 'session' : 'unavailable',
    });
  }
  async loadModels(settings: SessionSettings): Promise<Partial<SessionSettings>> {
    if (this.busy) return {};
    this.modelLoading = false;
    this.modelError = '';
    this.models = [{ id: MINICPM_MODEL_ID, object: 'model', name: MINICPM_MODEL_ID }];
    try {
      this.modelsBase = apiTarget(settings.apiBase).base;
    } catch {
      this.modelsBase = '';
    }
    this.update({});
    return settings.modelId === MINICPM_MODEL_ID ? {} : { modelId: MINICPM_MODEL_ID };
  }
  // 端点地址只有 audio / omni 两种会话；视频走 omni，每个 Unit 带一帧画面。
  private realtimeMode(settings: SessionSettings, wantsVideo: boolean) {
    if (!wantsVideo) return 'audio';
    return 'omni';
  }
  private requireModel(settings: SessionSettings) {
    apiTarget(settings.apiBase);
    if (settings.modelId !== MINICPM_MODEL_ID)
      throw new Error(t('当前只支持 MiniCPM-o-5.5。'));
  }
  private async fcPayload(settings: SessionSettings) {
    if (!settings.segmentsJson.trim())
      throw new Error(t('请先加载场景预设，或在高级选项里填写 system segments。'));
    let segments = JSON.parse(settings.segmentsJson);
    const selected = this.scene?.buildQuickSettings?.(this.defaults || {})?.has(settings.preset)
      ? settings.preset
      : this.scene?.fallbackQuickSetting;
    const builtinTools = this.scene?.tools?.(this.defaults || {}, selected) || [];
    const epoch = this.epoch;
    const routes = await mcpToolRoutes(new Set(builtinTools.map((tool: any) => tool.function?.name)), settings.mcpPresetIds);
    if (epoch !== this.epoch) throw new Error(t('启动已取消。'));
    this.mcpTools = routes;
    const tools = [...builtinTools, ...Array.from(routes.values(), (route) => route.definition)];
    this.onSettings?.({ toolsJson: JSON.stringify(tools, null, 2) });
    if (!Array.isArray(segments) || !Array.isArray(tools))
      throw new Error(t('System segments 和 tools 必须是 JSON 数组。'));
    segments = segments.filter(
      (segment: any) => segment?.kind === 'text' && typeof segment.text === 'string',
    );
    segments = (await this.scene?.prepareSystem?.(structuredClone(segments))) || segments;
    this.onSettings?.({ segmentsJson: JSON.stringify(segments, null, 2) });
    // 开摄像头时给开头的统一前缀补上画面那一句；只改发出去的这份，面板里的 segments 不动。
    const prefixAt = segments.findIndex((segment: any) => segment?.kind === 'text');
    if (settings.fcVideo && prefixAt >= 0)
      segments = segments.map((segment: any, i: number) =>
        i === prefixAt ? { ...segment, text: withVideoSlot(segment.text) } : segment,
      );
    // 高级选项里改过的前缀段、任务段（开画面、不开画面各一份）只改发出去的这份；任务段里的会话时间照样刷新。
    const edited = settings.systemTextActive ? withSystemText(segments, settings) : segments;
    if (edited !== segments)
      segments = (await this.scene?.prepareSystem?.(structuredClone(edited))) || edited;
    if (!segments.length) throw new Error(t('System segments 至少需要一个文本段。'));
    const wantsVideo = Boolean(this.definition.video || settings.fcVideo);
    return {
      fc_duplex: true,
      system: { segments, ...(tools.length ? { tools } : {}) },
      generate_audio: true,
      ...(wantsVideo ? { max_slice_nums: normalizeMaxSliceNums(settings.maxSliceNums) } : {}),
    };
  }
  private requestPermissions() {
    if (this.definition.protocol === 'fc') {
      try {
        this.scene?.requestPermissions?.(this.defaults);
      } catch {
        // 定位失败不影响开始对话，工具调用时会退回到默认位置。
      }
    }
  }
  async start(
    settings: SessionSettings,
    video: HTMLVideoElement | null,
    takePreviewVideo?: () => MediaStream | null,
  ) {
    if (!this.alive || this.busy || this.view.configLoading || this.view.recordingPending) return;
    if (settings.inputMode === 'file') {
      if (!settings.inputFile) throw new Error(t('请先在高级选项的输入与设备中选择文件并确认。'));
      const videoFile = Boolean(
        this.definition.video || (this.definition.protocol === 'fc' && settings.fcVideo),
      );
      if (
        settings.inputFile.type &&
        !settings.inputFile.type.startsWith(videoFile ? 'video/' : 'audio/')
      )
        throw new Error(
          t(videoFile ? '当前画面模式请选择视频文件。' : '当前语音模式请选择音频文件。'),
        );
    }
    const webrtc = false;
    if (webrtc && settings.inputMode === 'file')
      throw new Error(t('WebRTC 需要使用实时输入。'));
    if (!webrtc) this.requireModel(settings);
    const teardown = this.stop();
    const epoch = this.epoch;
    const current = () => this.alive && this.epoch === epoch;
    this.requestPermissions();
    this.protocolEvents = [];
    this.cadenceNumber = 0;
    this.lastVoiceAt = 0;
    this.cadenceResults.clear();
    this.fcInputByUnit.clear();
    this.pendingInputs.clear();
    const wantsVideo = Boolean(
      this.definition.video || (this.definition.protocol === 'fc' && settings.fcVideo),
    );
    if (wantsVideo && video && settings.inputMode === 'live') {
      const owned = settings.videoSource !== 'screen';
      const stream = takePreviewVideo ? takePreviewVideo() : owned ? null : screenStream();
      if (takePreviewVideo && (!stream || !stream.getVideoTracks().some((track) => track.readyState === 'live')))
        throw new Error(t('视频预览尚未准备好。'));
      if (stream) this.preparedCamera = { stream, video, owned };
    }
    this.update({
      phase: 'connecting',
      error: '',
      detail: t('正在准备连接'),
      dirty: true,
      startedAt: null,
      messages: [],
      ledger: [],
      timeline: [],
      cadence: [],
      units: [],
      cardVisible: false,
      metrics: {},
      recordingSessionId: '',
      sessionId: '',
      traceId: '',
      modelIdentity: {},
      effectiveConfig: {},
      modelSource: 'unavailable',
      configSource: 'unavailable',
      model: settings.modelId,
    });
    const fail = (error: unknown) => {
      if (current()) {
        this.stop();
        this.update({ phase: 'error', error: messageOf(error) });
      }
    };
    let rtc: WebRtcTransport | undefined;
    const createTransport = (url: string, player: any) => {
      rtc = new WebRtcTransport(url, {
        offerUrl: publicPath('/api/webrtc/offer'),
        protocol: this.definition.protocol,
        wantsVideo,
        settings,
        video,
        playback: player,
        microphone: this.preparedMicrophone,
        videoStream: this.preparedCamera?.stream,
      });
      this.input = rtc;
      rtc.setMuted(this.view.muted);
      return rtc;
    };
    const socketProtocols = () =>
      realtimeProtocols(settings.apiKey, settings.apiKeyBase, settings.apiBase);
    const socketUrl = () => {
      if (webrtc) {
        const url = new URL('/api/webrtc/offer', location.href);
        clientIdentity(url, this.options.native ? 'mobile' : 'desktop');
        return url.href;
      }
      const target = apiTarget(settings.apiBase);
      const url = new URL(target.base + (target.query || ''), location.origin);
      if (!url.searchParams.has('ref_audio_lang'))
        url.searchParams.set('ref_audio_lang', getLang() === 'zh' ? 'zh' : 'en');
      return realtimeUrl(
        url.toString(),
        settings.modelId,
        this.realtimeMode(settings, wantsVideo),
      );
    };
    try {
      await teardown;
      if (!current()) return;
      if (this.options.native && settings.inputMode === 'live') {
        // On iOS, settle the recording audio session before constructing the
        // playback context, then retain this stream throughout the call. A
        // permission-only open/close followed by a 16 kHz context changes the
        // device route/rate while AI playback is already running.
        const stream = await openMicrophone({
            ...(wantsVideo ? { channelCount: 1 } : {}),
            // WebKit 326286: system echo cancellation can distort all playback
            // even with one native-rate context. Select this when opening the
            // track: applyConstraints on an existing track doesn't reset it.
            ...(this.supportsIOSAudioCompatibility && settings.iosAudioCompatibility !== false
              ? {
                  channelCount: 1,
                  echoCancellation: false,
                  noiseSuppression: false,
                  autoGainControl: false,
                }
              : {}),
            ...(settings.micDevice ? { deviceId: { exact: settings.micDevice } } : {}),
        });
        if (!current()) {
          releaseMicrophone(stream);
          return;
        }
        this.preparedMicrophone = stream;
      }
      this.activeTrace = this.newNetworkTrace(!webrtc);
      this.lastTrace = this.activeTrace;
      this.update({ traceId: this.activeTrace.traceId });
      const player = new (AudioPlayer as any)({
        trace: this.activeTrace,
        renderedAudioUploadUrl:
          this.options.renderedAudioUploadUrl ?? publicPath('/api/diagnostics/rendered-audio'),
        getPlaybackDelayMs: () => this.latestSettings?.playbackDelay ?? settings.playbackDelay,
        reportGaps: !webrtc && settings.audioGapDiagnostics !== false,
      });
      this.player = player;
      if (this.view.recordingUrl) URL.revokeObjectURL(this.view.recordingUrl);
      this.recordingBlob = null;
      this.update({ recordingUrl: '', cameraRecordingFilename: '', recordingPending: false });
      const localCameraEnabled = settings.recordCameraLocally && wantsVideo && settings.inputMode === 'live';
      const recorder = !webrtc && (settings.recordSession || localCameraEnabled)
        ? wantsVideo && video
          ? new (SessionVideoRecorder as any)(video)
          : new (SessionRecorder as any)()
        : null;
      this.recorder = recorder;
      player.onRawAudio = (samples: Float32Array, rate: number, timestamp: number) =>
        recorder?.pushRight(samples, rate, timestamp);
      player.onMetrics = (data: any) => {
        if (current()) this.update({ metrics: { ...this.view.metrics, ...data } });
      };
      if (!webrtc && settings.audioGapDiagnostics !== false) {
        player.onGap = (gap: any) => {
          if (!current()) return;
          this.appendAudioGap(gap.gap_ms, gap.unit_index, gap.input_id);
          this.update({
            metrics: {
              ...this.view.metrics,
              last_gap_ms: gap.gap_ms,
              gap_count: gap.gap_idx,
            },
          });
        };
      }
      // 用点按时解锁好的声音（见 audio-unlock.ts），自动开始的会话在手机上才有声音。
      player.init(takePrimedAudio());
      trackAudio(player.ctx);
      await player.ctx?.resume();
      if (!current()) return;
      if (!webrtc && settings.recordSession) await player.startRenderedRecording();
      if (!current()) return;
      if (settings.speakerDevice) {
        try {
          if (!player.ctx?.setSinkId)
            throw new Error(t('此浏览器不支持选择扬声器，将使用系统默认。'));
          await player.ctx.setSinkId(settings.speakerDevice);
        } catch (error) {
          if (current()) this.log(t('输出设备'), messageOf(error));
        }
      }
      if (!current()) return;
      const binaryMedia: BinaryWsMedia | null = null;
      this.binaryMedia = binaryMedia;
      const pendingInput: MediaChunk[] = [];
      const sendChunk = (chunk: MediaChunk) => {
        if (!current() || this.view.paused) return;
        if (this.definition.protocol === 'fc' && !this.fc?.ready) return;
        try {
          const samples = chunk.audio;
          const audio = base64(samples.buffer);
          const frame = chunk.frameBase64;
          if (wantsVideo && !frame) throw new Error(t('视频输入没有可用画面。'));
          // 暂停时不往模型送声音和画面；连接不断，恢复后接着聊。
          if (this.fc?.ready) {
            this.fc.appendAudio({
              audioBase64: audio,
              videoFrame: wantsVideo ? frame || null : null,
            });
            this.update({
              metrics: {
                ...this.view.metrics,
                chunksSent: (this.view.metrics.chunksSent || 0) + 1,
                latest_input_unit: this.view.metrics.chunksSent || 0,
              },
            });
          }
          if (this.ordinary && !this.ordinary.running) {
            pendingInput.push(chunk);
            return;
          }
          this.recorder?.pushLeft(samples);
          if (this.ordinary?.running)
            this.ordinary.sendChunk({
              audio_base64: audio,
              ...(wantsVideo && frame ? { frame_base64_list: [frame] } : {}),
            });
        } catch (error) {
          fail(error);
        }
      };
      const startInput = async () => {
        if (!current()) return;
        if (rtc) {
          await rtc.start();
          rtc.setMuted(this.view.muted);
          this.update({ camera: wantsVideo });
          return;
        }
        if (wantsVideo && !video) throw new Error(t('视频预览尚未准备好。'));
        if (wantsVideo && takePreviewVideo && settings.inputMode === 'live' &&
          !this.preparedCamera?.stream.getVideoTracks().some((track) => track.readyState === 'live'))
          throw new Error(t('视频预览尚未准备好。'));
        const onEnd = () => {
          if (!current()) return;
          if (this.fc?.ready) {
            this.fileFinishing = true;
            this.fc.close('file_replay_finished');
            this.fcTimer = setTimeout(() => this.finishFileReplay(), 10000);
            this.update({ detail: t('文件已发送完，正在接收最后的输出') });
          } else {
            this.finishFileReplay();
          }
        };
        const currentSettings = this.latestSettings || settings;
        const input: InputSource =
          settings.inputMode === 'file'
            ? ordinaryFile(settings, wantsVideo ? video : null, sendChunk, onEnd, (text) =>
                this.log(t('输入'), text),
              )
            : new OrdinaryLive(
                {
                  ...settings,
                  mirror: currentSettings.mirror,
                },
                wantsVideo ? video : null,
                sendChunk,
                (value) => {
                  if (current()) this.micLevel(value);
                },
                fail,
                {
                  context: this.options.native ? player.ctx : undefined,
                  microphone: this.preparedMicrophone ?? undefined,
                  camera: this.preparedCamera?.stream,
                  mobile: this.options.mobile,
                },
              );
        this.preparedCamera = null;
        this.input = input;
        input.updateMixer?.(currentSettings);
        if (recorder && !wantsVideo && !recorder.recording) recorder.start();
        await input.start();
        if (!current() || this.input !== input) {
          input.stop();
          return;
        }
        input.setMuted?.(this.view.muted);
        if (this.view.paused) input.pause?.();
        const liveCamera = Boolean(input.getCameraStream?.());
        const recordCamera = liveCamera && localCameraEnabled;
        if (recorder && wantsVideo && !recorder.recording && (settings.recordSession || recordCamera)) {
          this.downloadCameraRecording = recordCamera;
          try {
            await recorder.start(
              {
                mimeType: settings.recordingMime,
                subtitle: recordCamera ? false : settings.recordingSubtitles,
                subtitleHeight: settings.subtitleHeight,
                subtitleOpacityBottom: settings.subtitleBottom / 100,
                subtitleOpacityTop: settings.subtitleTop / 100,
              },
              {
                leftAudioStream: input.getAudioOutputStream?.(),
                leftAudioBuffer: input.getFullAudioBuffer?.(),
              },
            );
          } catch (error) {
            if (current()) {
              if (recordCamera) this.setError(error);
              else this.log(t('录制会话'), messageOf(error));
            }
          }
          if (!current()) return;
          if (this.view.paused && recorder.recording) recorder.pause();
        }
        this.update({ camera: wantsVideo });
      };
      if (this.definition.protocol === 'ordinary') {
        const session = new (RealtimeSession as any)('playground', {
          trace: this.activeTrace,
          audioPlayer: player,
          onPlaybackResult: (result: PlaybackResult) =>
            this.playResult(player, recorder, result, current()),
          getWsUrl: socketUrl,
          getWsProtocols: socketProtocols,
          ...(webrtc ? { createTransport: (url: string) => createTransport(url, player) } : {}),
          enableReconnect: false,
          binaryMedia,
        });
        this.ordinary = session;
        // Cleanup may be called by the transport itself, including a terminal server close.
        // Defer to avoid re-entering cleanup while it is still releasing its resources.
        let closingReason = t('会话已结束');
        session.onSystemLog = (text: string) => {
          if (!current()) return;
          this.log('system', text);
          if (/Session closed|Session stopped|Timeout:|reached limit|Connection ended/.test(text))
            closingReason = text;
          this.update({ detail: text });
        };
        session.onCleanup = () =>
          queueMicrotask(() => {
            if (current()) {
              if (/timeout/i.test(closingReason)) this.timeoutNotice();
              this.stop({ drain: session._drainOnClose });
              this.update({ detail: closingReason });
            }
          });
        session.onQueueUpdate = (queue: any) => {
          if (current()) this.queueUpdate(queue);
        };
        session.onQueueDone = () => {
          if (current()) {
            this.queueUpdate(null);
            playAlarmBell();
            this.update({ phase: 'connecting', detail: t('已接入，正在准备会话') });
          }
        };
        session.onPrepared = () => playSessionChime();
        session.onListenResult = (result: any) => {
          if (current())
            this.update({
              phase: 'listening',
              ...(result.text
                ? {
                    messages: [
                      ...this.view.messages,
                      { id: uid(), role: 'user', text: result.text },
                    ],
                  }
                : {}),
            });
        };
        session.onProtocolEvent = (event: any) => {
          if (!current()) return;
          if (event.dir === 'server' && event.full) this.ordinaryUnit(event.full);
          if (event.type === 'session.created') this.sessionFacts(event.full || {});
          if (event.type === 'session.config')
            this.update({ effectiveConfig: event.full || {}, configSource: 'session' });
          this.captureEvent(
            event.dir || 'server',
            event.full || { type: event.type, summary: event.summary },
          );
          if (event.type !== 'input.append') this.log(event.type, event.summary || '');
        };
        session.onPauseStateChange = (state: string) => {
          if (current()) {
            this.update({ paused: state === 'paused' });
            this.setInputPaused(state === 'paused');
          }
        };
        session.onForceListenChange = (forceListen: boolean) => {
          if (current()) this.update({ forceListen });
        };
        session.onMetrics = (data: any) => {
          if (!current()) return;
          const metrics = { ...this.view.metrics };
          for (const [key, value] of Object.entries(data)) {
            if (value !== undefined && value !== null) metrics[key] = value;
          }
          this.update({ metrics });
          if (data.connectionState === 'failed') fail(new Error(t('连接中断，自动重连未成功。')));
          else if (data.connectionState === 'reconnecting')
            this.update({ phase: 'connecting', detail: t('正在恢复连接') });
          else if (data.connectionState === 'connected')
            this.update({ phase: 'listening', detail: '' });
          if (data.chunksSent !== undefined) this.update({ unit: data.chunksSent });
        };
        await session.start(
          settings.systemPrompt,
          ordinaryPayload(settings, wantsVideo),
          async () => {
            if (!current()) throw new Error(t('启动已取消。'));
            await startInput();
          },
        );
        if (!current()) {
          session.cancelQueue();
          return;
        }
        pendingInput.splice(0).forEach(sendChunk);
        this.update({
          phase: 'listening',
          startedAt: Date.now(),
          sessionId: session.sessionId,
          recordingSessionId: session.recordingSessionId || session.sessionId,
          detail: '',
        });
      } else {
        await this.sceneSetup(settings, epoch);
        this.scene?.buildQuickSettings?.(this.defaults || {});
        this.scene?.tools?.(this.defaults || {}, settings.preset);
        const payload = await this.fcPayload(settings);
        if (!current()) return;
        const client = new (FcRealtimeClient as any)({
          binaryMedia,
          trace: this.activeTrace,
          ...(webrtc ? { createTransport: (url: string) => createTransport(url, this.player) } : {}),
          onSend: (event: any) => this.captureEvent('client', event),
          onEvent: (event: any, metadata: any) => {
            if (!current()) return;
            try {
              this.handleFc(event, fail, metadata);
            } catch (error) {
              fail(error);
            }
          },
          onStatus: (text: string) => {
            if (current() && text === 'WebSocket closed') {
              if (this.fileFinishing) this.finishFileReplay();
              else fail(new Error(t('会话连接已断开，请重新开始。')));
            }
          },
        });
        this.fc = client;
        this.fcTimer = setTimeout(
          () => fail(new Error(t('会话准备超时，请重试或检查模型服务。'))),
          180000,
        );
        await client.connect(socketUrl(), socketProtocols());
        if (!current()) {
          client.disconnect();
          return;
        }
        await this.scene?.reset?.();
        if (!current()) {
          client.disconnect();
          return;
        }
        this.readyInput = startInput;
        client.initSession(payload);
      }
    } catch (error) {
      fail(error);
    }
  }
  private finishFileReplay() {
    this.stop({ drain: true });
    this.update({ detail: t('文件回放结束，已生成的音频继续播放') });
  }
  /** FC 事件里与文本区有关的部分：思考、工具调用（说的话走 speech）。 */
  private timelineEvent(event: any) {
    const type = event.type;
    const callId = String(event.tool_call_id || '');
    if (type === 'response.think.delta') this.appendTimeline('think', textFromSteps(event.steps));
    else if (type === 'response.think.end') this.sealTimeline('think');
    else if (type === 'response.tool_call.begin' && callId)
      this.updateTool(callId, {
        status: 'calling',
        ...(event.call?.name ? { name: event.call.name } : {}),
      });
    else if (type === 'response.tool_call.done' && callId) {
      let args: Record<string, any> = {};
      try {
        const raw = event.call?.arguments;
        args = typeof raw === 'string' ? JSON.parse(raw) : raw || {};
      } catch {
        args = {};
      }
      this.updateTool(callId, {
        name: event.call?.name || 'unknown',
        args,
        status: event.error ? 'error' : 'running',
        ...(event.error ? { error: t('模型给出的调用格式不对') } : {}),
      });
    }
  }
  private toolFinished(callId: string, outcome?: ToolOutcome) {
    if (!callId) return;
    this.updateTool(callId, {
      status: outcome && outcome.error ? 'error' : 'done',
      ...(outcome && outcome.error ? { error: outcome.error } : {}),
      ...(outcome && outcome.cardTitle ? { cardTitle: outcome.cardTitle } : {}),
    });
  }
  private handleFc(event: any, fail: (error: unknown) => void, metadata: any = {}) {
    const type = event.type;
    if (type === 'overlay.input_sent') {
      this.captureEvent('client', {
        type: 'input.append',
        input: { input_id: event.input_id },
        transport: 'webrtc',
      });
      this.update({
        unit: event.unit_index + 1,
        metrics: {
          ...this.view.metrics,
          chunksSent: event.unit_index + 1,
          latest_input_unit: event.unit_index,
        },
      });
      return;
    }
    this.captureEvent('server', event);
    const responseUnit = Number(event.unit_index);
    if (Number.isInteger(responseUnit) && responseUnit >= 0) {
      const latestInput = Number(this.view.metrics.latest_input_unit);
      if (Number.isInteger(latestInput) && latestInput >= responseUnit) {
        const unitLag = latestInput - responseUnit;
        this.update({
          metrics: {
            ...this.view.metrics,
            response_unit_index: responseUnit,
            unit_lag: unitLag,
            unit_lag_level: unitLag >= 3 ? 'critical' : unitLag >= 2 ? 'warning' : 'ok',
          },
        });
      }
    }
    if (Array.isArray(event.steps))
      this.update({
        metrics: {
          ...this.view.metrics,
          generation_steps: (this.view.metrics.generation_steps || 0) + event.steps.length,
        },
      });
    if (/^response\.(think|tool_call|non_spoken)\./.test(type) || type === 'response.spoken.end') {
      this.update({ ledger: [...this.view.ledger, event] });
    }
    this.unitEvent(event);
    if (type === 'session.queued' || type === 'session.queue_update') this.queueUpdate(event);
    if (type === 'session.created' || type === 'session.resumed') {
      this.queueUpdate(null);
      for (const item of this.pendingSceneSends.splice(0))
        if (item.epoch === this.epoch) this.fc?.[item.method](...item.args);
      this.scene?.onReady?.();
      clearTimeout(this.fcTimer);
      const startInput = this.readyInput;
      this.readyInput = undefined;
      const inputEpoch = this.epoch;
      if (startInput)
        void startInput()
          .then(() => {
            if (inputEpoch === this.epoch) this.update({ phase: 'listening', detail: '' });
          })
          .catch(fail);
      this.update({
        phase: startInput ? 'connecting' : 'listening',
        detail: startInput ? t('正在准备媒体输入') : '',
        startedAt: type === 'session.resumed' ? this.view.startedAt : Date.now(),
        sessionId: event.session_id || this.view.sessionId,
        recordingSessionId: event.recording_session_id || event.session_id || this.view.recordingSessionId,
        model: event.model?.profile_id || this.view.model,
        modelIdentity: event.model || (type === 'session.resumed' ? this.view.modelIdentity : {}),
        modelSource: event.model
          ? 'session'
          : type === 'session.resumed'
            ? this.view.modelSource
            : 'unavailable',
        effectiveConfig:
          event.session_config || (type === 'session.resumed' ? this.view.effectiveConfig : {}),
        configSource: event.session_config
          ? 'session'
          : type === 'session.resumed'
            ? this.view.configSource
            : 'unavailable',
      });
    }
    if (type === 'session.closed' && !event.error && !event.diagnostic) {
      if (this.fileFinishing) {
        this.finishFileReplay();
        return;
      }
      if (event.reason === 'timeout') this.timeoutNotice();
      this.stop();
      this.update({ detail: t('会话结束：{reason}', { reason: event.reason || 'closed' }) });
      return;
    }
    if (type === 'error' || type === 'session.failed' || type === 'session.closed') {
      fail(
        new Error(
          event.error?.message ||
            event.diagnostic?.message ||
            event.message ||
            event.reason ||
            t('会话已结束'),
        ),
      );
      return;
    }
    const mapping: Record<string, keyof Scene> = {
      'response.unit.started': 'onUnitStarted',
      'response.think.begin': 'onThinkBegin',
      'response.think.delta': 'onThinkDelta',
      'response.think.end': 'onThinkEnd',
      'response.tool_call.begin': 'onToolCallBegin',
      'response.tool_call.done': 'onToolCallDone',
      'response.spoken.end': 'onSpokenEnd',
    };
    this.timelineEvent(event);
    const name = mapping[type];
    const callId = String(event.tool_call_id || '');
    if (type === 'response.tool_call.done' && callId && !event.error) {
      const route = this.mcpTools.get(event.call?.name);
      if (route) {
        if (this.mcpCalls.has(callId)) return;
        this.mcpCalls.add(callId);
        const epoch = this.epoch;
        const finish = (content: string, isError: boolean) => {
          if (this.epoch !== epoch) return;
          this.scene?.onMcpToolSettled?.();
          this.sceneClient(epoch)?.sendToolResult({ toolCallId: callId, content });
          this.toolFinished(callId, isError ? { error: content } : undefined);
        };
        Promise.resolve()
          .then(() => callMcpTool(route, event.call.arguments))
          .then(({ content, isError }) => finish(content, isError))
          .catch((error: unknown) => finish(messageOf(error), true));
        return;
      }
    }
    if (name && typeof this.scene?.[name] === 'function') {
      const result = (this.scene[name] as (event: any) => any)(event);
      if (result?.then) {
        const epoch = this.epoch;
        result
          .then((outcome: ToolOutcome) => {
            if (this.epoch === epoch && type === 'response.tool_call.done' && !event.error)
              this.toolFinished(callId, outcome);
          })
          .catch((error: unknown) => {
            if (this.epoch !== epoch) return;
            if (type === 'response.tool_call.done')
              this.updateTool(callId, { status: 'error', error: messageOf(error) });
            this.setError(error);
          });
      } else if (type === 'response.tool_call.done' && !event.error)
        this.toolFinished(callId, result);
    } else if (type === 'response.tool_call.done' && !event.error) this.toolFinished(callId);
    if (type === 'response.unit.committed')
      this.update({
        unit: Number(event.unit_index) + 1,
        metrics: {
          ...this.view.metrics,
          checkpoint: this.binaryMedia?.usesOpus ? {} : event.resume || {},
          unit_index: event.unit_index,
        },
      });
    if (type === 'response.warning')
      this.update({ detail: event.message || event.code || t('模型返回警告') });
    if (type === 'response.debug')
      this.update({
        metrics: {
          ...this.view.metrics,
          debug: event,
          debugUpdated: new Date().toLocaleTimeString(),
        },
      });
    if (type === 'response.spoken.delta') {
      const text = textFromSteps(event.steps);
      this.scene?.onSpokenDelta?.(event, text);
      if (event.audio || event.audio_via_rtp) {
        this.update({
          metrics: { ...this.view.metrics, audioChunks: (this.view.metrics.audioChunks || 0) + 1 },
        });
      }
      if (this.acceptPlayback?.(event) !== false)
        this.playResult(this.player, this.recorder, { text, audio: event.audio, metadata }, true);
    }
    if (type === 'response.spoken.end' && ['listen', 'turn_eos'].includes(event.reason)) {
      this.playResult(this.player, this.recorder, { endTurn: true }, true);
    }
    if (type === 'response.tool_call.delta')
      this.scene?.onToolCallDelta?.(event, textFromSteps(event.steps));
    if (
      ![
        'response.spoken.delta',
        'response.think.delta',
        'response.tool_call.delta',
        'response.unit.started',
        'response.unit.committed',
      ].includes(type)
    )
      this.log(type, event.full_text || event.message || event.call?.name || event.reason || '');
  }
  /** 只有「外部事件」场景用得上：把输入框里的文字作为独立事件注入正在进行的会话。 */
  async send(text: string): Promise<boolean> {
    if (this.definition.id !== 'standalone' || !this.fc?.ready)
      throw new Error(t('请先开始会话，再通过语音与助手交流。'));
    const eventId = `pg_${uid()}`;
    this.fc.sendStandaloneEvent({ content: text, eventId });
    this.scene?.onExternalEvent?.(eventId, text);
    this.update({ messages: [...this.view.messages, { id: uid(), role: 'user', text }] });
    return true;
  }
  mixerLevels() {
    const result: Record<string, number | undefined> = { fileLUFS: this.input?.fileLUFS?.() };
    for (const [key, analyser] of Object.entries(this.input?.meterNodes?.() || {})) {
      if (!analyser) continue;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((n, v) => n + v * v, 0) / samples.length);
      result[key] = rms > 0 ? 20 * Math.log10(rms) : -60;
    }
    return result;
  }
  mirrorCamera() {
    this.input?.toggleMirror?.();
    this.onSettings?.({ mirror: !this.latestSettings?.mirror });
  }
  pause() {
    if (this.definition.protocol === 'fc') {
      if (this.fc?.ready && !this.fileFinishing) {
        const paused = !this.view.paused;
        this.update({ paused });
        this.setInputPaused(paused);
      }
    } else this.ordinary?.pauseToggle();
  }
  private setInputPaused(paused: boolean) {
    if (paused) {
      this.input?.pause?.();
      this.recorder?.pause();
    } else {
      this.input?.resume?.();
      this.recorder?.resume();
    }
  }
  forceListen() {
    this.ordinary?.toggleForceListen();
    this.resetItalianSpeech();
  }
  mute() {
    const muted = !this.view.muted;
    this.input?.setMuted?.(muted);
    this.update({ muted });
  }
  private releasePreparedCamera() {
    const camera = this.preparedCamera;
    this.preparedCamera = null;
    if (!camera) return;
    if (camera.owned) camera.stream.getTracks().forEach((track) => track.stop());
    if (camera.video.srcObject === camera.stream) camera.video.srcObject = null;
  }
  stop({ drain = false } = {}) {
    this.resetItalianSpeech();
    const recorder = this.recorder;
    const downloadCameraRecording = this.downloadCameraRecording;
    const recordingId = this.view.recordingSessionId || this.view.sessionId || 'session';
    this.recorder = null;
    this.downloadCameraRecording = false;
    recorder?.cancelPending?.();
    const recording = recorder?.recording;
    if (recording) this.update({ recordingPending: true });
    const cameraRecordingClosed: Promise<{ blob: Blob }> | null =
      recording && downloadCameraRecording ? recorder.stop() : null;
    this.epoch++;
    const wasFileFinishing = this.fileFinishing;
    this.fileFinishing = false;
    this.pendingSceneSends = [];
    this.mcpTools.clear();
    this.mcpCalls.clear();
    this.queueUpdate(null);
    clearTimeout(this.fcTimer);
    this.readyInput = undefined;
    this.binaryMedia?.close();
    this.binaryMedia = null;
    this.input?.stop();
    this.input = null;
    this.releasePreparedCamera();
    this.scene?.pause?.();
    releaseMicrophone(this.preparedMicrophone);
    this.preparedMicrophone = null;
    let transportClosed: Promise<unknown> = Promise.resolve();
    if (this.ordinary) {
      const ordinary = this.ordinary;
      transportClosed = ordinary.running ? ordinary.stop({ drain }) : ordinary.cancelQueue();
      drain = drain || ordinary._drainOnClose;
      this.ordinary = null;
    }
    if (this.fc) {
      transportClosed = waitForSocketClose(this.fc.ws, this.activeTrace);
      this.fc.onEvent = null;
      this.fc.onStatus = null;
      if (!wasFileFinishing) this.fc.close('client_closed');
      this.fc = null;
    }
    if (!drain) this.player?.stop();
    const playbackClosed = this.player || this.activeTrace
      ? this.closePlayback(this.player, this.activeTrace, transportClosed, drain)
      : transportClosed;
    const closing = [this.teardown, playbackClosed];
    if (recording) {
      const recordingClosed = (
        cameraRecordingClosed ?? (drain ? playbackClosed : Promise.resolve()).then(() => recorder.stop())
      )
        .then((result: { blob: Blob }) => {
          if (!result.blob.size || (!this.alive && !downloadCameraRecording)) return;
          const extension = result.blob.type.includes('mp4')
            ? 'mp4'
            : result.blob.type.includes('webm')
              ? 'webm'
              : 'wav';
          const url = URL.createObjectURL(result.blob);
          const filename = downloadCameraRecording ? `o5-${recordingId}.${extension}` : '';
          if (this.alive) {
            this.recordingBlob = result.blob;
            this.recordingExtension = extension;
            if (this.view.recordingUrl) URL.revokeObjectURL(this.view.recordingUrl);
            this.update({ recordingUrl: url, cameraRecordingFilename: filename });
          }
          if (filename) {
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            anchor.click();
          }
          if (!this.alive) setTimeout(() => URL.revokeObjectURL(url), 1000);
        })
        .catch((error) => this.setError(error))
        .finally(() => this.update({ recordingPending: false }));
      closing.push(recordingClosed);
    }
    this.player = null;
    this.activeTrace = null;
    this.speech('', true);
    this.update({
      phase: 'idle',
      startedAt: null,
      micLevel: 0,
      camera: false,
      muted: false,
      paused: false,
      forceListen: false,
      detail: '',
      messages: this.view.messages.map((m) =>
        m.pending ? { ...m, pending: false, failed: true } : m,
      ),
    });
    this.teardown = Promise.all(closing);
    return this.teardown;
  }
  async share(settings: SessionSettings, comment: string) {
    const id = this.view.recordingSessionId;
    if (!id) throw new Error(t('服务未返回可分享的会话编号。'));
    const base = settings.shareSource;
    const path = `/api/sessions/${encodeURIComponent(id)}`;
    const recordingBlob = this.recordingBlob;
    const recordingExtension = this.recordingExtension;
    if (comment.trim()) {
      try {
        const response = await fetch(applicationUrl(base, `${path}/comment`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ comment: comment.trim() }),
        });
        if (!response.ok)
          throw new Error(t('保存备注失败（{status}）', { status: response.status }));
      } catch (error) {
        this.setError(error);
      }
    }
    if (recordingBlob?.size) {
      try {
        const form = new FormData();
        form.append('file', recordingBlob, `recording.${recordingExtension}`);
        const response = await fetch(applicationUrl(base, `${path}/upload-recording`), {
          method: 'POST',
          body: form,
        });
        if (!response.ok)
          throw new Error(t('上传录制失败（{status}）', { status: response.status }));
      } catch (error) {
        if (this.definition.video) throw error;
        this.setError(error);
      }
    }
    try {
      const key = 'minicpmo45_recent_sessions';
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      const list = Array.isArray(stored)
        ? stored.filter((item) => item && typeof item.id === 'string')
        : [];
      const appType =
        this.definition.id === 'audio-duplex'
          ? 'audio_duplex'
          : this.definition.video
            ? 'omni_duplex'
            : 'streaming';
      localStorage.setItem(
        key,
        JSON.stringify(
          [
            { id, appType, savedAt: new Date().toISOString() },
            ...list.filter((item: any) => item.id !== id),
          ].slice(0, 20),
        ),
      );
    } catch {
      /* Local history is optional. */
    }
    const url = new URL(applicationUrl(base, `/s/${encodeURIComponent(id)}`), location.href).href;
    void navigator.clipboard?.writeText(url).catch(() => {});
    return url;
  }
  clear() {
    this.stop();
    if (this.view.recordingUrl) URL.revokeObjectURL(this.view.recordingUrl);
    this.recordingBlob = null;
    this.protocolEvents = [];
    this.update(emptyView());
  }
  dispose() {
    this.stop();
    this.fetchAbort?.abort();
    this.alive = false;
    if (this.view.recordingUrl) URL.revokeObjectURL(this.view.recordingUrl);
    this.listeners.clear();
    this.scene?.dispose?.();
    this.scene = null;
    this.stage = null;
  }
}
