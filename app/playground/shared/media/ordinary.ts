import workletUrl from '../../../shared/duplex/lib/capture-processor.js?url';
import { releaseMicrophone } from './audio-unlock';
import nativeWorkletUrl from './native-capture-processor.js?url';
import { resampleAudio } from '../../../shared/core/duplex-utils.js';
import { FileAudioProvider } from './ordinary-audio-file.js';
import { FileMediaProvider } from './ordinary-video-file.js';
import type { SessionSettings } from '../session/types';
import { t } from '../i18n';
import { screenStream, type VideoSource } from './screen-share';
import { ScreenAudioMixer } from './screen-audio-mixer';
import { cameraDeviceId, openFacingCamera } from '../../../shared/core/camera-facing.js';
import { applyFilePlayback, filePlaybackVolume } from './file-playback';
import { encodeVideoFrame } from './video-frame';

export function openLiveCamera(
  front: boolean,
  settings: Pick<SessionSettings, 'highQualityVideo' | 'moderateQualityVideo' | 'cameraVga' | 'recordCameraLocally'>,
  mobile: boolean,
  previousDeviceId = '',
) {
  const facing = front ? 'user' : 'environment';
  if (settings.cameraVga) {
    return openFacingCamera(facing, previousDeviceId, {
      targetSize: { width: 640, height: 480 },
      preferTargetOnOpen: true,
      requireTarget: true,
    });
  }
  const resolution = !settings.highQualityVideo && settings.moderateQualityVideo
    ? {
        targetSize: mobile ? { width: 1080, height: 1440 } : { width: 1440, height: 1080 },
        preferTargetOnOpen: mobile,
      }
    : { maximize: settings.highQualityVideo || settings.recordCameraLocally };
  return openFacingCamera(facing, previousDeviceId, resolution);
}

export type MediaChunk = { audio: Float32Array; frameBase64?: string };
export interface InputSource {
  start(): Promise<void>;
  stop(): void;
  setMuted?(muted: boolean): void;
  pause?(): void;
  resume?(): void;
  updateMixer?(settings: SessionSettings): void;
  setSpeaker?(deviceId: string): Promise<void>;
  setVideoSource?(source: VideoSource): Promise<void>;
  meterNodes?(): Record<string, AnalyserNode | undefined>;
  fileLUFS?(): number | undefined;
  getAudioOutputStream?(): MediaStream | null;
  getCameraStream?(): MediaStream | null;
  getFullAudioBuffer?(): Float32Array | null;
  flip?(): Promise<void>;
  toggleMirror?(): void;
}

/** Cameras and shared screens send complete frames at their captured dimensions. */
export class OrdinaryLive implements InputSource {
  private stream: MediaStream | null = null;
  private camera: MediaStream | null;
  private ctx: AudioContext | null = null;
  private microphone: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private node: AudioWorkletNode | null = null;
  private recordingStream: MediaStream | null = null;
  private silent: GainNode | null = null;
  private mixer: ScreenAudioMixer | null = null;
  private cancelled = false;
  private canvas = document.createElement('canvas');
  private flipping = false;
  private videoChange = Promise.resolve();
  private front: boolean;
  private mirror: boolean;
  private source: VideoSource;
  /** 换来源、翻转镜头的那一瞬间没有画面，沿用最后一帧。 */
  private lastFrame = '';
  constructor(
    private settings: SessionSettings,
    private video: HTMLVideoElement | null,
    private chunk: (c: MediaChunk) => void,
    private level: (value: number) => void,
    private onError: (error: unknown) => void,
    private captureOptions: {
      context?: AudioContext;
      microphone?: MediaStream;
      camera?: MediaStream;
      mobile?: boolean;
    } = {},
  ) {
    this.front = settings.frontCamera;
    this.mirror = settings.mirror;
    this.source = video ? settings.videoSource || 'camera' : 'camera';
    this.camera = captureOptions.camera ?? null;
  }
  private ensure() {
    if (this.cancelled) throw new Error(t('输入启动已取消。'));
  }
  async start() {
    const video = this.video;
    if (video) {
      await this.changeVideo(() => {
        const camera = this.camera;
        return camera?.getVideoTracks().some((track) => track.readyState === 'live')
          ? this.attachVideo(video, camera)
          : this.openCamera();
      });
    }
    this.ensure();
    const prepared = this.captureOptions.microphone;
    const device = this.settings.micDevice;
    const deviceConstraint = device ? { deviceId: { exact: device } } : {};
    const constraints = this.video
      ? { audio: { channelCount: 1, ...deviceConstraint }, video: false }
      : { audio: device ? deviceConstraint : true };
    const stream = prepared?.getAudioTracks().some((track) => track.readyState === 'live')
      ? prepared
      : await navigator.mediaDevices.getUserMedia(constraints);
    if (this.cancelled) {
      releaseMicrophone(stream);
      return;
    }
    this.stream = stream;
    const native = Boolean(this.captureOptions.context);
    const ctx = (this.ctx = this.captureOptions.context || new AudioContext({ sampleRate: 16000 }));
    await ctx.audioWorklet.addModule(native ? nativeWorkletUrl : workletUrl);
    this.ensure();
    this.node = new AudioWorkletNode(
      ctx,
      native ? 'native-capture-processor' : 'capture-processor',
      {
        processorOptions: { chunkSize: native ? ctx.sampleRate : 16000 },
        ...(native ? { channelCount: 1, channelCountMode: 'explicit' } : {}),
      },
    );
    this.node.port.onmessage = (event) => {
      if (this.cancelled || event.data.type !== 'chunk') return;
      try {
        const audio = native
          ? resampleAudio(event.data.audio, ctx.sampleRate, 16000)
          : event.data.audio;
        this.level(
          Math.sqrt(audio.reduce((sum: number, v: number) => sum + v * v, 0) / audio.length),
        );
        this.chunk({ audio, ...(this.video ? { frameBase64: this.frame() } : {}) });
      } catch (error) {
        this.onError(error);
      }
    };
    this.microphone = ctx.createMediaStreamSource(stream);
    if (!native) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.node);
    }
    this.connectCapture();
    this.silent = ctx.createGain();
    this.silent.gain.value = 0;
    this.node.connect(this.silent).connect(ctx.destination);
    const recording = ctx.createMediaStreamDestination();
    this.node.connect(recording);
    this.recordingStream = recording.stream;
    this.node.port.postMessage({ command: 'start' });
    await ctx.resume();
    this.ensure();
  }
  private connectCapture() {
    const { ctx, microphone, node } = this;
    if (!ctx || !microphone || !node) return;
    this.mixer?.stop();
    this.mixer = null;
    microphone.disconnect();
    if (this.source === 'screen') {
      this.mixer = new ScreenAudioMixer(ctx, microphone);
      this.mixer.output.connect(node);
    } else {
      microphone.connect(this.analyser || node);
    }
  }
  private changeVideo(change: () => Promise<void>) {
    const result = this.videoChange.then(() => {
      this.ensure();
      return change();
    });
    this.videoChange = result.catch(() => {});
    return result;
  }
  /** 共享屏幕的流由页面管理，这里只停自己开的摄像头。 */
  private releaseCamera() {
    if (this.source === 'camera') this.camera?.getTracks().forEach((track) => track.stop());
    this.camera = null;
  }
  private async openCamera(switching = false) {
    if (!this.video) return;
    // 切换前后摄像头时记下原来那颗，确保换到的是另一颗（见 camera-facing.js）。
    const previous = switching && this.source === 'camera' ? cameraDeviceId(this.camera) : '';
    this.releaseCamera();
    let stream: MediaStream;
    if (this.source === 'screen') {
      const shared = screenStream();
      if (!shared) throw new Error(t('屏幕共享已经停止。'));
      stream = shared;
    } else {
      stream = await openLiveCamera(this.front, this.settings, Boolean(this.captureOptions.mobile), previous);
      if (this.cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
    }
    this.camera = stream;
    await this.attachVideo(this.video, stream);
  }
  private async attachVideo(video: HTMLVideoElement, stream: MediaStream) {
    video.removeAttribute('src');
    video.style.display = '';
    if (video.srcObject !== stream) video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    video.style.transform = this.mirrored() ? 'scaleX(-1)' : 'none';
    await video.play();
    this.ensure();
    if (!video.videoWidth) throw new Error(t('摄像头没有可用画面。'));
  }
  private mirrored() {
    return this.source === 'camera' && this.front !== this.mirror;
  }
  private frame() {
    const video = this.video!;
    if (
      !video.videoWidth ||
      !this.camera?.getVideoTracks().some((track) => track.readyState === 'live')
    ) {
      if (this.lastFrame) return this.lastFrame;
      throw new Error(t('摄像头没有可用画面。'));
    }
    const { videoWidth: sw, videoHeight: sh } = video;
    const width = sw,
      height = sh;
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d')!;
    ctx.save();
    if (this.source === 'camera' && this.mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0);
    ctx.restore();
    this.lastFrame = encodeVideoFrame(this.canvas, this.settings.videoFrameEncoding, this.settings.jpegQuality);
    return this.lastFrame;
  }
  meterNodes() {
    return { mic: this.analyser ?? undefined };
  }
  getAudioOutputStream() {
    return this.recordingStream;
  }
  getCameraStream() {
    return this.source === 'camera' ? this.camera : null;
  }
  async flip() {
    if (this.flipping) throw new Error(t('摄像头正在切换，请稍候。'));
    this.flipping = true;
    try {
      await this.changeVideo(async () => {
        const previous = this.front;
        this.front = !previous;
        try {
          await this.openCamera(true);
        } catch (error) {
          this.front = previous;
          if (!this.cancelled) await this.openCamera().catch((recovery) => this.onError(recovery));
          throw error;
        }
      });
    } finally {
      this.flipping = false;
    }
  }
  toggleMirror() {
    this.mirror = !this.mirror;
    if (this.video) this.video.style.transform = this.mirrored() ? 'scaleX(-1)' : 'none';
  }
  /** 对话中换画面来源（摄像头 / 共享屏幕），不用重开会话。 */
  async setVideoSource(source: VideoSource) {
    if (!this.video) return;
    await this.changeVideo(async () => {
      if (source === this.source) return;
      const previous = this.source;
      this.releaseCamera();
      this.source = source;
      try {
        await this.openCamera();
      } catch (error) {
        this.releaseCamera();
        this.source = previous;
        if (!this.cancelled) await this.openCamera().catch((recovery) => this.onError(recovery));
        throw error;
      }
      if (!this.cancelled) this.connectCapture();
    });
  }
  setMuted(muted: boolean) {
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }
  stop() {
    if (this.cancelled) return;
    this.cancelled = true;
    this.node?.port.postMessage({ command: 'stop' });
    this.node?.disconnect();
    this.silent?.disconnect();
    this.recordingStream?.getTracks().forEach((track) => track.stop());
    this.mixer?.stop();
    this.mixer = null;
    this.microphone?.disconnect();
    this.analyser?.disconnect();
    releaseMicrophone(this.stream);
    if (this.video?.srcObject === this.camera && this.video) this.video.srcObject = null;
    this.releaseCamera();
    if (!this.captureOptions.context) void this.ctx?.close().catch(() => {});
  }
}

/** Same original file algorithms, with scoped DOM dependencies instead of page-global IDs. */
export function ordinaryFile(
  settings: SessionSettings,
  video: HTMLVideoElement | null,
  chunk: (c: MediaChunk) => void,
  onEnd: () => void,
  log: (s: string) => void,
): InputSource {
  if (!settings.inputFile) throw new Error(t('请先选择输入文件。'));
  const audio = document.createElement('audio');
  const player = video || audio;
  const hasVideo = Boolean(video);
  const fileAudioMode = settings.fileAudioMode;
  const fields: Record<string, any> = {
    fileAudioEl: audio,
    videoEl: video,
    frameCanvas: document.createElement('canvas'),
    mxMicTarget: { value: settings.micTarget },
    mxMicTrim: { value: settings.micTrim },
    mxFileTarget: { value: settings.fileTarget },
    mxFileTrim: { value: settings.fileTrim },
    mxMonitor: { value: settings.monitor },
    mxFileMeasured: {},
    mxFileAuto: {},
  };
  let cancelled = false;
  const env = {
    get settings() {
      return settings;
    },
    log,
    field: (id: string) => fields[id],
    ensure: () => {
      if (cancelled) throw new Error(t('文件准备已取消。'));
    },
  };
  const options = {
    audioMode: video
      ? fileAudioMode === 'file'
        ? 'video'
        : fileAudioMode
      : fileAudioMode === 'mixed'
        ? 'mixed'
        : 'file',
    padBeforeSec: settings.padBefore,
    padAfterSec: settings.padAfter,
    frameOffset: settings.frameOffset,
    videoFrameEncoding: settings.videoFrameEncoding,
    jpegQuality: settings.jpegQuality,
  };
  const Provider = (video ? FileMediaProvider : FileAudioProvider) as any;
  const provider = new Provider(settings.inputFile, options, env);
  provider.onChunk = (c: MediaChunk) => {
    if (!cancelled) chunk(c);
  };
  provider.onEnd = () => {
    if (!cancelled) onEnd();
  };
  return {
    async start() {
      try {
        env.ensure();
        applyFilePlayback(player, filePlaybackVolume(settings, hasVideo));
        if (settings.speakerDevice) {
          try {
            if (!player.setSinkId) throw new Error(t('浏览器不支持选择扬声器，将使用系统默认。'));
            await player.setSinkId(settings.speakerDevice);
          } catch (error) {
            log(String(error));
          }
          env.ensure();
        }
        await provider.start();
        if (!cancelled && settings.speakerDevice && provider._micCtx?.setSinkId)
          await provider._micCtx
            .setSinkId(settings.speakerDevice)
            .catch((error: unknown) => log(String(error)));
        if (cancelled) provider.stop();
      } catch (error) {
        provider.stop();
        throw error;
      }
    },
    stop() {
      cancelled = true;
      provider.stop();
    },
    async setSpeaker(deviceId: string) {
      if (provider._micCtx?.setSinkId) await provider._micCtx.setSinkId(deviceId || '');
      if (player.setSinkId) await player.setSinkId(deviceId || '');
      else if (deviceId) throw new Error(t('浏览器不支持选择扬声器，请使用系统默认。'));
    },
    meterNodes() {
      const n = provider.mixerNodes;
      return { mic: n.micAnalyser, file: n.fileAnalyser, mix: n.mixAnalyser };
    },
    fileLUFS() {
      return provider.measuredLUFS;
    },
    setMuted(muted: boolean) {
      provider._micStream?.getAudioTracks().forEach((track: MediaStreamTrack) => {
        track.enabled = !muted;
      });
    },
    updateMixer(next: SessionSettings) {
      const nodes = provider.mixerNodes;
      if (nodes.micGain)
        nodes.micGain.gain.value = Math.pow(
          10,
          (next.micTarget - next.micMeasured + next.micTrim) / 20,
        );
      if (next.fileVolume !== settings.fileVolume || next.monitor !== settings.monitor)
        applyFilePlayback(player, filePlaybackVolume({ ...next, fileAudioMode }, hasVideo));
      if (nodes.fileGain) nodes.fileGain.gain.value = Math.pow(10, next.fileTrim / 20);
      settings = next;
      for (const [id, key] of Object.entries({
        mxMicTarget: 'micTarget',
        mxMicTrim: 'micTrim',
        mxFileTarget: 'fileTarget',
        mxFileTrim: 'fileTrim',
        mxMonitor: 'monitor',
      }))
        fields[id].value = (next as any)[key];
    },
    getAudioOutputStream() {
      return provider.getAudioOutputStream?.() || null;
    },
    getFullAudioBuffer() {
      return provider.getFullAudioBuffer?.() || null;
    },
    pause() {
      provider.pause();
    },
    resume() {
      provider.resume();
    },
  };
}
