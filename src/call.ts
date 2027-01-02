import { createUnitLog, type Unit } from './units';
import { createTurn, type Turn } from './orb/turn';
import { PlaybackQueue, cue } from './playback';
import { quality, type Preferences } from './preferences';
import { sceneDefinition } from './scenes/catalog';
import { addTime, readAnswerPoint } from './scenes/answer/tools';
import { renderTask } from './scenes/daily/prompt';
import { dailySpec, dailyRunner, type Data, type Config } from './scenes/daily/tools';
import { photoFrame } from './scenes/reading/photos';
import { practiceTurns } from './scenes/reading/turns';
import { base64, openSession, readText, type Client } from './scenes/realtime';
import {
  MIC_SPEECH_DB,
  type Scene,
  type SceneEvent,
  type SceneContext,
  type SessionController,
  type SentFrame,
  type Tool,
} from './scenes/types';

export type Phase = 'idle' | 'connecting' | 'live' | 'ended';
export type Source = 'audio' | 'camera' | 'screen' | 'file';
export type LogKind = 'speech' | 'tool' | 'result' | 'text';
export type CustomPrompt = { prefix?: string; task?: string };
export interface Options {
  prefs: Preferences;
  custom: CustomPrompt;
  audioPrompt: CustomPrompt;
  screenEnded: () => void;
  id: string;
  lang: 'zh' | 'en';
  en: boolean;
  source: Source;
  tools: boolean;
  config: Config;
  photo: string;
  video: HTMLVideoElement;
  host: HTMLElement;
  file?: File;
  turn: (v: Turn) => void;
  units: (units: Unit[]) => void;
  phase: (v: Phase) => void;
  status: (v: string) => void;
  caption: (v: string) => void;
  draft: (v: string) => void;
  log: (v: string, kind: LogKind) => void;
  show: (v: Data) => void;
  mark: (v: { x: number; y: number }) => void;
}
export function sceneSpec({
  id,
  lang,
  config,
  tools,
}: Pick<Options, 'id' | 'lang' | 'config' | 'tools'>) {
  if (id === 'daily') return dailySpec(config, lang, tools);
  const definition = sceneDefinition(id);
  if (!definition) throw Error('Unknown scene: ' + id);
  if (definition.input === 'camera')
    return { prompt: definition.instructions(lang), tools: definition.tools(lang) };
  const { module } = definition;
  return lang === 'en' ? (module.english ?? module) : module;
}
export function createCall(o: Options) {
  const { id, lang, en, video } = o;
  let { prefs, source } = o;
  const definition = sceneDefinition(id);
  // Scenes with their own page manage feedback themselves.
  const page = definition && definition.input !== 'camera' ? definition : undefined;
  const queueAudio = new PlaybackQueue();
  let sessionId = '',
    sent = -1,
    received = -1;
  let input: GainNode | undefined, screenInput: MediaStreamAudioSourceNode | undefined;
  function mixScreen(stream?: MediaStream) {
    if (!player || !input) return;
    screenInput?.disconnect();
    screenInput = stream?.getAudioTracks().some((t) => t.readyState === 'live')
      ? player.createMediaStreamSource(stream)
      : undefined;
    screenInput?.connect(input);
    input.gain.value = screenInput ? 0.5 : 1;
  }
  function beep(hz: number) {
    if (!page && prefs.earcons && player && output && !signal.aborted)
      cue(player, output, hz);
  }
  const fileAudio = source === 'file' && prefs.fileAudio !== 'mic';
  const fileOnly = fileAudio && prefs.fileAudio === 'file';
  const abort = new AbortController(),
    { signal } = abort;
  const access = { language: lang, model: o.config.model, scene: id, input: definition?.input };
  let scene: Scene | undefined,
    client: Client | undefined,
    ready = false,
    paused = false,
    muted = false,
    level = -60,
    speech = false;
  let player: AudioContext | undefined, output: GainNode | undefined;
  const turn = createTurn();
  const units = createUnitLog(o.units);
  let lastTurn: Turn = 'listening';
  let microphone: MediaStreamTrack | undefined;
  let caption = '',
    queue = Promise.resolve();
  let textEvent = 0;
  const frames: SentFrame[] = [];
  function stop(error?: Error) {
    if (signal.aborted) return;
    abort.abort();
    if (player) void player.close();
    video.pause();
    video.srcObject = null;
    video.removeAttribute('src');
    video.load();
    frames.length = 0;
    if (ready && page?.keepResult) {
      scene?.pause?.();
      o.phase('ended');
    } else {
      scene?.dispose();
      scene = undefined;
      o.phase('idle');
    }
    o.caption('');
    o.status(error?.message || '');
  }
  function track(stream: MediaStream) {
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (signal.aborted) {
      release();
      signal.throwIfAborted();
    }
    signal.addEventListener('abort', release, { once: true });
    for (const t of stream.getTracks())
      t.addEventListener(
        'ended',
        () => {
          if (stream === share && t.kind === 'audio') return mixScreen();
          if (stream === share && id === 'daily' && ready && source === 'screen') {
            void resumeAudio().catch(stop);
          } else stop();
        },
        { signal },
      );
    return stream;
  }
  function cameraReady() {
    const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
    return track?.readyState === 'live' && track.enabled && !track.muted && video.readyState >= 2;
  }
  let share: MediaStream | undefined;
  async function shareScreen() {
    const { width, height } = quality(prefs.screenWidth);
    const stream = track(
      await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: width, max: width }, height: { ideal: height, max: height } },
        audio: { suppressLocalAudioPlayback: false },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      } as DisplayMediaStreamOptions),
    );
    share = stream;
    return stream;
  }
  // A screen share can be stopped from browser chrome. Reuse the audio graph
  // (including the microphone mute state) while opening an audio-only session.
  async function resumeAudio() {
    ready = false;
    source = 'audio';
    share?.getTracks().forEach((t) => t.stop());
    share = undefined;
    mixScreen();
    video.srcObject = null;
    client?.close();
    client = undefined;
    o.screenEnded();
    o.phase('connecting');
    if (caption) o.log(caption, 'speech');
    caption = '';
    o.draft('');
    o.caption('');
    client = await connect(false, o.audioPrompt);
  }

  async function changeVideo(openCamera: () => Promise<boolean | undefined>) {
    if (!ready || signal.aborted || id !== 'daily') return;
    if (source === 'screen') {
      const previous = share;
      const opened = await openCamera();
      if (signal.aborted || !previous || previous !== share) return;
      if (!opened) {
        video.srcObject = previous;
        await video.play();
        return;
      }
      previous.getTracks().forEach((t) => t.stop());
      share = undefined;
      mixScreen();
      source = 'camera';
    } else if (source === 'camera') {
      const previous = video.srcObject;
      try {
        video.srcObject = await shareScreen();
        await video.play();
        signal.throwIfAborted();
        mixScreen(share);
        source = 'screen';
      } catch (error) {
        if (signal.aborted) return;
        share?.getTracks().forEach((t) => t.stop());
        share = undefined;
        video.srcObject = previous;
        if (previous) await video.play();
        throw error;
      }
    }
    return source;
  }

  let startFile: (() => void) | undefined;
  async function capture() {
    if (source === 'file') {
      if (!o.file) throw Error(en ? 'Choose a file' : '请选择文件');
      const url = URL.createObjectURL(o.file);
      signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true });
      video.addEventListener(
        'error',
        () => stop(Error(en ? 'Could not decode the selected file.' : '无法解码所选文件。')),
        { signal, once: true },
      );
      video.src = url;
      video.muted = true;
      video.addEventListener(
        'ended',
        () => {
          const timer = setTimeout(() => stop(), prefs.padAfter * 1000);
          signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        },
        { signal },
      );
    } else if (source === 'screen') {
      video.srcObject = await shareScreen();
    }
    if (source !== 'camera') await video.play();
    signal.throwIfAborted();
    if (source === 'file') {
      video.pause();
      video.currentTime = 0;
      startFile = () => {
        const timer = setTimeout(() => void video.play().catch(stop), prefs.padBefore * 1000);
        signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      };
      if (!video.videoWidth) return;
    }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    function sample() {
      const w = video.videoWidth,
        h = video.videoHeight;
      if (w && h) {
        const limit = quality(source === 'screen' ? prefs.screenWidth : prefs.cameraWidth);
        const scale =
          source === 'file'
            ? 1
            : Math.min(1, limit.width / Math.max(w, h), limit.height / Math.min(w, h));
        const width = Math.max(1, Math.round(w * scale)),
          height = Math.max(1, Math.round(h * scale));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
      }
      if (source !== 'file' && !cameraReady()) context.fillRect(0, 0, canvas.width, canvas.height);
      else context.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', prefs.jpeg).split(',')[1];
    }
    if (source !== 'file') return sample;
    let scheduled: string | undefined;
    let timer: number;
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    function scheduleFrame() {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        scheduled = sample();
      }, prefs.frameOffset * 1000);
    }
    const play = startFile!;
    startFile = () => {
      play();
      scheduleFrame();
    };
    return () => {
      const frame = scheduled ?? sample();
      scheduled = undefined;
      scheduleFrame();
      return frame;
    };
  }
  const control: SessionController = {
    snapshot: () => ({ paused, muted }),
    mixerLevels: () => ({ mic: level }),
    pause: () => {
      paused = !paused;
    },
  };
  const ctx: SceneContext & { speechSeen: () => boolean; micActive: () => boolean } = {
    access,
    en,
    stageEl: o.host,
    camera: source === 'camera',
    getClient: () => client,
    shell: { setStatus: o.status },
    speechSeen: () => speech,
    micActive: () => !muted && level >= MIC_SPEECH_DB,
  };
  const runDaily = dailyRunner(lang, en ? 'en' : 'zh', signal, (card) => {
    beep(880);
    o.show(card);
  });
  const spec = sceneSpec(o);
  const tools = spec.tools;
  async function execute(e: SceneEvent) {
    if (signal.aborted || !e.tool_call_id) return;
    const session = client;
    const name = e.call?.name;
    let result: unknown;
    try {
      if (e.error || !name || !tools.some((t) => t.function.name === name)) throw Error('Invalid tool');
      const raw = e.call?.arguments;
      const a = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!a || typeof a !== 'object' || Array.isArray(a)) throw Error('Expected JSON object');
      if (name === 'point_at') {
        if (source === 'camera' && !cameraReady()) throw Error('Camera unavailable');
        const p = readAnswerPoint(a);
        if (!p)
          throw Error(
            lang === 'en'
              ? 'Use only the center point with integer coordinates 0 ≤ x ≤ 1000 and 0 ≤ y ≤ 1000.'
              : '只传中心点的整数坐标，满足 0 ≤ x ≤ 1000 且 0 ≤ y ≤ 1000。',
          );
        o.mark(p);
        result = { status: 'shown' };
      } else if (name === 'add_time') result = addTime(a, lang);
      else result = await runDaily(name, a);
    } catch (err) {
      result = { error: (err as Error).message };
    }
    if (!signal.aborted)
      session?.sendToolResult({
        toolCallId: e.tool_call_id,
        content: typeof result === 'string' ? result : JSON.stringify(result),
      });
  }
  function receive(e: SceneEvent & { sample_rate?: number; session_id?: string }) {
    units.receive(e);
    if (
      e.type === 'response.spoken.delta' ||
      (e.type === 'response.spoken.end' && e.reason === 'listen')
    ) {
      const index = e.input_id?.match(/^input_(\d+)$/)?.[1];
      const n = index ? Number(index) : e.unit_index;
      if (Number.isSafeInteger(n)) received = Math.max(received, n);
    }
    if (!page) turn.event(e.type, e.tool_call_id);
    switch (e.type) {
      case 'session.created':
        sessionId = typeof e.session_id === 'string' ? e.session_id : '';
        sent = received = -1;
        queueAudio.lastGapMs = 0;
        queueAudio.finish();
        ready = true;
        o.phase('live');
        scene?.onReady?.();
        startFile?.();
        beep(660);
        break;
      case 'response.unit.started':
        scene?.onUnitStarted?.(e);
        break;
      case 'response.tool_call.begin':
        scene?.onToolCallBegin?.(e);
        break;
      case 'response.tool_call.done':
        if (scene) scene.onToolCallDone?.(e);
        else {
          const key = e.tool_call_id;
          if (key) turn.beginTool(key);
          queue = queue
            .then(() => execute(e))
            .finally(() => {
              if (key) turn.endTool(key);
            });
        }
        break;
      case 'response.spoken.delta': {
        const text = readText(e.steps);
        scene?.onSpokenDelta?.(e, text);
        if (control.acceptPlayback && !control.acceptPlayback(e)) break;
        if (text) {
          if (player) turn.text(player.currentTime);
          caption += text;
          o.caption(caption);
          o.draft(caption);
        }
        if (e.audio && player && output) {
          const samples = new Float32Array(
            Uint8Array.from(atob(e.audio), (c) => c.charCodeAt(0)).buffer,
          );
          if (!samples.length) break;
          const rate = e.sample_rate || 24000;
          const at = queueAudio.schedule(
            player.currentTime,
            samples,
            rate,
            prefs.buffer ? prefs.delay : 0,
          );
          const buffer = player.createBuffer(1, samples.length, rate);
          buffer.copyToChannel(samples, 0);
          const node = player.createBufferSource();
          node.buffer = buffer;
          node.connect(output);
          node.start(at);
        }
        break;
      }
      case 'response.spoken.end':
        scene?.onSpokenEnd?.(e);
        if (e.reason === 'turn_eos' || e.reason === 'listen') {
          queueAudio.finish();
          if (caption) o.log(caption, 'speech');
          o.draft('');
          caption = '';
        }
        break;
    }
  }
  function connect(video: boolean, custom: CustomPrompt) {
    const template = custom.task?.trim() || spec.prompt;
    const prompt = id === 'daily' ? renderTask(template) : template;
    return openSession(access, video, prompt, tools, signal, receive, stop, o.log, {
      onInput: units.input,
      ordinary: id === 'daily' && !o.tools,
      prefix: custom.prefix,
      slices: prefs.slices,
      adaptive: !page && prefs.adaptive,
    });
  }

  async function openMic() {
    return track(
      await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(prefs.mic ? { deviceId: { exact: prefs.mic } } : {}),
          echoCancellation: true,
        },
      }),
    );
  }
  async function start() {
    try {
      if (!o.config.ready)
        throw Error(
          en
            ? 'Set REALTIME_URL and API_KEY in .env and restart.'
            : '请在 .env 填写 REALTIME_URL 和 API_KEY 并重启服务。',
        );
      signal.throwIfAborted();
      player = new AudioContext();
      output = player.createGain();
      output.connect(player.destination);
      const resume = player.resume();
      const sink =
        prefs.speaker && 'setSinkId' in player
          ? (player as AudioContext & { setSinkId: (id: string) => Promise<void> })
              .setSinkId(prefs.speaker)
              .catch(() => {
                throw Error(
                  en ? 'Select an available speaker in Settings.' : '请在设置中重新选择可用的扬声器。',
                );
              })
          : undefined;
      const [, grab] = await Promise.all([resume, source !== 'audio' ? capture() : undefined, sink]);
      signal.throwIfAborted();

      let frame: HTMLCanvasElement | undefined, still: string | undefined;
      if (page) {
        if (id === 'reading') frame = await photoFrame(o.photo);
        else if (page.input === 'canvas') frame = document.createElement('canvas');
        signal.throwIfAborted();
        if (id === 'reading') still = frame!.toDataURL('image/jpeg', 0.9).split(',')[1];
        scene = page.module.create(
          ctx,
          () => stop(),
          frame,
          (key) => (key ? frames.find((f) => f.id === key) : frames.at(-1)),
        );
        if (id === 'reading') scene = practiceTurns(control, ctx, scene);
        scene.render();
      }
      await player.audioWorklet.addModule('/mic.js');
      signal.throwIfAborted();
      input = player.createGain();
      if (!fileOnly) {
        const mic = await openMic();
        microphone = mic.getAudioTracks()[0];
        player.createMediaStreamSource(mic).connect(input);
      }
      if (share) mixScreen(share);
      if (fileAudio) {
        if (!fileOnly) input.gain.value = 0.5;
        const audio = player.createMediaElementSource(video);
        video.muted = false;
        audio.connect(input);
        const monitor = player.createGain();
        monitor.gain.value = fileOnly ? (video.videoWidth ? prefs.fileVolume / 100 : 1) : 0;
        audio.connect(monitor).connect(output);
      }
      // Keep the worklet clock running even for a file with a silent audio track.
      const clock = player.createConstantSource();
      clock.offset.value = 0;
      clock.connect(input);
      clock.start();
      const packet = new AudioWorkletNode(player, 'microphone');
      const analyser = player.createAnalyser();
      analyser.fftSize = 1024;
      const samples = new Float32Array(analyser.fftSize);
      input.connect(analyser);
      const meter = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        level = muted
          ? -60
          : 10 * Math.log10(Math.max(1e-6, samples.reduce((s, v) => s + v * v, 0) / samples.length));
        speech ||= ready && ctx.micActive();
        if (ready && player && !page) {
          const next = turn.sample(player.currentTime, queueAudio.end, muted, ctx.micActive());
          if (next !== lastTurn) o.turn((lastTurn = next));
        }
      }, 32);
      signal.addEventListener(
        'abort',
        () => {
          clearInterval(meter);
          packet.port.close();
        },
        { once: true },
      );
      packet.port.onmessage = ({ data }: { data: ArrayBuffer }) => {
        if (!ready || paused || signal.aborted) return;
        try {
          const jpeg =
            (source !== 'audio' && grab?.()) ||
            still ||
            frame?.toDataURL('image/jpeg', 0.9).split(',')[1];
          const key = client?.appendAudio({
            audioBase64: base64(muted && !fileAudio && !screenInput ? new ArrayBuffer(64000) : data),
            videoFrame: jpeg,
          });
          if (key) sent++;
          if (frame && key && jpeg) {
            frames.push({ id: key, jpeg });
            if (frames.length > (page?.frameHistory ?? 1)) frames.shift();
          }
        } catch (error) {
          stop(error as Error);
        }
      };
      input.connect(packet).connect(player.destination);
      client = await connect(!!(frame || grab), o.custom);
    } catch (error) {
      stop(error as Error);
    }
  }
  return {
    start,
    changeVideo,
    metrics: () => ({
      sessionId,
      lag: received < 0 ? 0 : Math.max(0, sent - received),
      gap: queueAudio.lastGapMs,
    }),
    stop: () => stop(),
    update(next: Preferences) {
      if (signal.aborted) return;
      if (next.speaker !== prefs.speaker && player && 'setSinkId' in player) {
        void (player as AudioContext & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(next.speaker)
          .catch(() => o.status(en ? 'Speaker unavailable.' : '扬声器不可用。'));
      }
      prefs = next;
    },
    text(content: string) {
      if (!client || !ready || signal.aborted) return;
      client.sendStandaloneEvent({ eventId: 'text_' + ++textEvent, content });
      o.log(content, 'text');
    },
    mute: (v: boolean) => {
      muted = v;
      if (microphone) microphone.enabled = !v;
    },
    silence: (v: boolean) => {
      if (output) output.gain.value = v ? 0 : 1;
    },
    dispose() {
      stop();
      scene?.dispose();
      scene = undefined;
    },
  };
}
