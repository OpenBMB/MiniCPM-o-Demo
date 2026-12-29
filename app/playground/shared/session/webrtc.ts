import { openLiveCamera, type InputSource } from '../media/ordinary';
import type { SessionSettings } from './types';

const PART_SIZE = 16 * 1024;
const MAX_MESSAGE = 16 * 1024 * 1024;

type Options = {
  offerUrl: string;
  protocol: 'fc' | 'ordinary';
  wantsVideo: boolean;
  settings: SessionSettings;
  video: HTMLVideoElement | null;
  playback: { attachRemoteAudio(stream: MediaStream): void };
  microphone: MediaStream | null;
  videoStream?: MediaStream;
};

export class WebRtcTransport extends EventTarget implements InputSource {
  readonly pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle', iceServers: [] });
  readonly channel = this.pc.createDataChannel('o5-control');
  readonly controller = new AbortController();
  readonly encoder = new TextEncoder();
  readonly decoder = new TextDecoder();
  onopen: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  private parts: Uint8Array<ArrayBuffer>[] = [];
  private size = 0;
  private closed = false;
  private opened = false;
  private stream: MediaStream | null = null;
  private camera: MediaStream | null = null;
  private remoteAudio: HTMLAudioElement | null = null;
  private paused = false;
  private muted = false;
  private forceListen = false;
  private front: boolean;
  private mirror: boolean;

  constructor(readonly url: string, private options: Options) {
    super();
    this.front = options.settings.frontCamera;
    this.mirror = options.settings.mirror;
    this.channel.binaryType = 'arraybuffer';
    this.channel.onopen = () => {
      this.opened = true;
      this.onopen?.();
    };
    this.channel.onmessage = ({ data }) => this.receive(data);
    this.channel.onclose = () => this.close();
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') this.close();
    };
    this.pc.ontrack = ({ track }) => {
      if (this.closed || track.kind !== 'audio') return;
      const stream = new MediaStream([track]);
      // Keep the Chromium remote track active while WebAudio renders and records it.
      const element = new Audio();
      element.muted = true;
      element.srcObject = stream;
      this.remoteAudio = element;
      options.playback.attachRemoteAudio(stream);
      void element.play().catch((error: unknown) => {
        if (!this.closed) this.onerror?.(error);
      });
    };
    void this.negotiate().catch((error: unknown) => {
      if (this.closed) return;
      this.onerror?.(error);
      this.close();
    });
  }

  get readyState() {
    if (this.closed) return WebSocket.CLOSED;
    return this.opened ? WebSocket.OPEN : WebSocket.CONNECTING;
  }

  private async negotiate() {
    const { settings, wantsVideo, microphone, protocol, offerUrl } = this.options;
    const { signal } = this.controller;
    const timeout = setTimeout(() => this.close(), 25000);
    this.channel.addEventListener('open', () => clearTimeout(timeout), { once: true });
    signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    const audio: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: protocol !== 'fc',
      autoGainControl: protocol !== 'fc',
      ...(settings.micDevice ? { deviceId: { exact: settings.micDevice } } : {}),
    };
    this.stream = microphone || (await navigator.mediaDevices.getUserMedia({ audio }));
    if (signal.aborted) {
      this.stream.getTracks().forEach((track) => track.stop());
      signal.throwIfAborted();
    }
    this.setMuted(this.muted);
    for (const track of this.stream.getAudioTracks()) this.pc.addTrack(track, this.stream);
    if (wantsVideo) await this.openCamera(this.options.videoStream);
    await this.pc.setLocalDescription(await this.pc.createOffer());
    const endpoint = new URL(this.url);
    const identity = Object.fromEntries(
      ['client_id', 'page_session_id', 'trace_id', 'traceparent']
        .map((key) => [key, endpoint.searchParams.get(key)])
        .filter(([, value]) => value),
    );
    const response = await fetch(offerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...this.pc.localDescription?.toJSON(),
        protocol,
        mode: wantsVideo ? 'omni' : 'audio',
        maxSliceNums: settings.maxSliceNums,
        identity,
      }),
      signal,
    });
    if (!response.ok) throw new Error(`WebRTC offer failed (${response.status})`);
    await this.pc.setRemoteDescription(await response.json());
  }

  send(message: string) {
    if (this.readyState !== WebSocket.OPEN) throw new Error('WebRTC control channel is closed');
    const bytes = this.encoder.encode(message);
    if (this.channel.bufferedAmount + bytes.length > MAX_MESSAGE) {
      this.close();
      throw new Error('WebRTC control buffer exceeded');
    }
    if (bytes.length <= PART_SIZE) {
      this.channel.send(message);
      return;
    }
    for (let offset = 0; offset < bytes.length; offset += PART_SIZE) {
      const slice = bytes.subarray(offset, offset + PART_SIZE);
      const part = new Uint8Array(slice.length + 1);
      part[0] = Number(offset + slice.length === bytes.length);
      part.set(slice, 1);
      this.channel.send(part);
    }
  }

  private receive(data: string | ArrayBuffer) {
    if (typeof data === 'string' && !this.size) {
      this.onmessage?.(new MessageEvent('message', { data }));
      return;
    }
    if (typeof data === 'string' || !data.byteLength) {
      this.close();
      return;
    }
    const part = new Uint8Array(data);
    this.size += part.length - 1;
    if (part[0] > 1 || this.size > MAX_MESSAGE) {
      this.close();
      return;
    }
    this.parts.push(part.subarray(1));
    if (!part[0]) return;
    const joined = new Uint8Array(this.size);
    let offset = 0;
    for (const chunk of this.parts) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    this.parts = [];
    this.size = 0;
    this.onmessage?.(new MessageEvent('message', { data: this.decoder.decode(joined) }));
  }

  async start() {
    this.controller.signal.throwIfAborted();
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.releaseCamera();
    if (this.options.video?.srcObject === this.camera && this.options.video)
      this.options.video.srcObject = null;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.controller.abort();
    if (this.remoteAudio) {
      this.remoteAudio.pause();
      this.remoteAudio.srcObject = null;
      this.remoteAudio = null;
    }
    this.stop();
    this.pc.close();
    this.dispatchEvent(new Event('close'));
    this.onclose?.();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    for (const track of this.stream?.getAudioTracks() || []) track.enabled = !muted;
  }

  private sendInputState() {
    if (this.readyState === WebSocket.OPEN)
      this.send(JSON.stringify({
        type: 'overlay.input_state',
        paused: this.paused,
        forceListen: this.forceListen,
      }));
  }

  pause() {
    this.paused = true;
    this.sendInputState();
  }

  resume() {
    this.paused = false;
    this.sendInputState();
  }

  setForceListen(active: boolean) {
    this.forceListen = active;
    this.sendInputState();
  }

  private releaseCamera() {
    if (this.camera && this.camera !== this.options.videoStream)
      this.camera.getTracks().forEach((track) => track.stop());
  }

  private async openCamera(preview?: MediaStream) {
    const { settings } = this.options;
    const stream = preview ?? await (settings.cameraVga
      ? openLiveCamera(this.front, settings, true)
      : navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 12, max: 15 },
          facingMode: this.front ? 'user' : 'environment',
        },
      }));
    const track = stream.getVideoTracks()[0];
    try {
      this.controller.signal.throwIfAborted();
      if ('contentHint' in track) track.contentHint = 'detail';
      const sender = this.pc.getSenders().find((item) => item.track?.kind === 'video');
      if (sender) await sender.replaceTrack(track);
      else {
        const videoSender = this.pc.addTrack(track, stream);
        const parameters = videoSender.getParameters();
        parameters.degradationPreference = 'maintain-resolution';
        for (const encoding of parameters.encodings) encoding.scaleResolutionDownBy = 1;
        // Browsers that reject these preferences can still send the preview track.
        await videoSender.setParameters(parameters).catch(() => {});
      }
      this.controller.signal.throwIfAborted();
    } catch (error) {
      if (!preview) stream.getTracks().forEach((item) => item.stop());
      throw error;
    }
    this.releaseCamera();
    this.camera = stream;
    if (this.options.video) {
      this.options.video.srcObject = stream;
      this.options.video.style.transform = this.mirror ? 'scaleX(-1)' : '';
      void this.options.video.play().catch(() => {});
    }
  }

  async flip() {
    const front = this.front;
    this.front = !front;
    try {
      await this.openCamera();
    } catch (error) {
      this.front = front;
      throw error;
    }
  }

  toggleMirror() {
    this.mirror = !this.mirror;
    if (this.options.video)
      this.options.video.style.transform = this.mirror ? 'scaleX(-1)' : '';
  }
}
