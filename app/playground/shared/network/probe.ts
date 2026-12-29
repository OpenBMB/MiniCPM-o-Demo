import { clientIdentity } from '../session/urls';

/** 独立测速探针。同源路径可由高级选项或构建环境覆盖，绝不能指向 API Gateway。 */
import { publicPath } from '../base-path';

export const DEFAULT_SPEED_PROBE_URL = publicPath('/speed-probe');

const PING_INTERVAL_MS = 1_000;
const SUCCESS_THRESHOLD_MS = 50;
const RTT_OBSERVATION_TIMEOUT_MS = 3_000;
const SILENCE_RECONNECT_MS = 3_000;
const STATUS_WINDOW_SAMPLES = 10;
const DISCONNECTED_GRACE_MS = 3_000;
const HISTORY_MS = 3 * 60_000;
const RECONNECT_MAX_MS = 10_000;

export type NetworkQuality = 'checking' | 'good' | 'fair' | 'poor';
export type NetworkSample = { at: number; rttMs: number | null };

/** Resolve an absolute ws(s) URL or a same-origin path against the current page. */
export function resolveSpeedProbeUrl(value: string): URL {
  const text = value.trim();
  if (!text) throw new Error('speed probe URL is empty');
  const url = /^wss?:\/\//i.test(text)
    ? new URL(text)
    : text.startsWith('/')
      ? new URL(text, location.href)
      : null;
  if (!url) throw new Error('speed probe URL must be ws(s) or same-origin path');
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('unsupported speed probe URL');
  return url;
}

export interface NetworkProbeSnapshot {
  quality: NetworkQuality;
  connected: boolean;
  samples: NetworkSample[];
  currentRttMs: number | null;
  rttP50Ms: number | null;
  rttP95Ms: number | null;
  jitterMs: number | null;
  lossRate: number;
  recentSuccesses: number;
  recentSamples: number;
  recentSuccessRate: number;
  consecutiveLosses: number;
  reconnectCount: number;
  lastSuccessAt: number | null;
  clientId: string;
  pageSessionId: string;
  probeUrl: string;
}

type PendingPing = { sentAt: number };

const emptySnapshot = (
  probeUrl: string,
  clientId: string,
  pageSessionId: string,
): NetworkProbeSnapshot => ({
  quality: 'checking',
  connected: false,
  samples: [],
  currentRttMs: null,
  rttP50Ms: null,
  rttP95Ms: null,
  jitterMs: null,
  lossRate: 0,
  recentSuccesses: 0,
  recentSamples: 0,
  recentSuccessRate: 0,
  consecutiveLosses: 0,
  reconnectCount: 0,
  lastSuccessAt: null,
  clientId,
  pageSessionId,
  probeUrl,
});

function percentile(values: number[], fraction: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return Math.round(sorted[index] * 10) / 10;
}

/** One browser tab's health against the independent public probe. */
export class NetworkProbe {
  readonly url: string;
  private readonly listeners = new Set<() => void>();
  private snapshot: NetworkProbeSnapshot;
  private socket: WebSocket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Map<number, PendingPing>();
  private sequence = 0;
  private reconnectDelay = 1_000;
  private stopped = true;
  private visible = true;
  private online = true;
  private disconnectedSince: number | null = null;
  private lastMessageAt = 0;

  constructor(url = DEFAULT_SPEED_PROBE_URL, surface = 'desktop') {
    const probe = resolveSpeedProbeUrl(url);
    const identity = clientIdentity(probe, surface);
    this.url = probe.toString();
    this.snapshot = emptySnapshot(this.url, identity.clientId, identity.pageSessionId);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.startHeartbeat();
    this.connect();
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.stopHeartbeat();
      this.resetWindow({ quality: 'checking', connected: this.snapshot.connected });
      return;
    }
    this.resetWindow({ quality: this.online ? 'checking' : 'poor' });
    this.lastMessageAt = Date.now();
    this.startHeartbeat();
    const socket = this.socket;
    if (socket?.readyState === WebSocket.OPEN) this.ping();
    else if (!socket && !this.reconnectTimer) this.connect();
  }

  setOnline(online: boolean) {
    if (this.online === online) return;
    this.online = online;
    if (!online) {
      this.pending.clear();
      this.emit({
        connected: false,
        quality: 'poor',
        consecutiveLosses: STATUS_WINDOW_SAMPLES,
      });
      return;
    }
    this.resetWindow({ quality: 'checking' });
    if (this.socket?.readyState === WebSocket.OPEN) this.ping();
    else if (!this.stopped && !this.reconnectTimer) this.connect();
  }

  stop() {
    this.stopped = true;
    this.clearTimers();
    this.pending.clear();
    this.disconnectedSince = null;
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'page stopped');
    this.emit({ connected: false, quality: 'checking' });
  }

  private clearTimers() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopHeartbeat();
  }

  private startHeartbeat() {
    if (this.heartbeatTimer || this.stopped) return;
    this.tick();
    this.heartbeatTimer = setInterval(() => this.tick(), PING_INTERVAL_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private resetWindow(patch: Partial<NetworkProbeSnapshot> = {}) {
    this.pending.clear();
    this.emit({
      samples: [],
      currentRttMs: null,
      rttP50Ms: null,
      rttP95Ms: null,
      jitterMs: null,
      lossRate: 0,
      recentSuccesses: 0,
      recentSamples: 0,
      recentSuccessRate: 0,
      consecutiveLosses: 0,
      lastSuccessAt: null,
      ...patch,
    });
  }

  private connect() {
    if (this.stopped) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.pending.clear();
    const disconnectedFor =
      this.disconnectedSince === null ? 0 : Date.now() - this.disconnectedSince;
    this.emit({
      connected: false,
      quality: !this.online
        ? 'poor'
        : this.disconnectedSince === null
          ? 'checking'
          : disconnectedFor >= DISCONNECTED_GRACE_MS
            ? 'poor'
            : 'fair',
    });

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.markDisconnected();
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener('open', () => {
      if (this.socket !== socket || this.stopped) return;
      this.reconnectDelay = 1_000;
      this.disconnectedSince = null;
      this.lastMessageAt = Date.now();
      this.resetWindow({ connected: true, quality: 'checking' });
      if (this.visible) this.ping();
    });
    socket.addEventListener('message', (event) => this.receive(event.data, socket));
    socket.addEventListener('error', () => {
      if (this.socket === socket && socket.readyState < WebSocket.CLOSING) socket.close();
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.pending.clear();
      this.markDisconnected();
      this.scheduleReconnect();
    });
  }

  private markDisconnected() {
    this.disconnectedSince ??= Date.now();
    const quality = Date.now() - this.disconnectedSince >= DISCONNECTED_GRACE_MS ? 'poor' : 'fair';
    this.emit({
      connected: false,
      quality,
      reconnectCount: this.snapshot.reconnectCount + 1,
    });
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private tick() {
    if (!this.visible || this.stopped) return;
    this.expirePending();
    const socket = this.socket;
    if (!this.online) {
      this.emit({ connected: false, quality: 'poor' });
      return;
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      if (this.disconnectedSince !== null) {
        this.record(null, Date.now());
        if (Date.now() - this.disconnectedSince >= DISCONNECTED_GRACE_MS)
          this.emit({ quality: 'poor' });
      }
      return;
    }
    if (Date.now() - this.lastMessageAt > SILENCE_RECONNECT_MS) {
      socket.close(4000, 'probe timeout');
      return;
    }
    this.ping();
  }

  private ping() {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const sequence = ++this.sequence;
    const sentAt = Date.now();
    this.pending.set(sequence, { sentAt });
    socket.send(
      JSON.stringify({
        type: 'ping',
        seq: sequence,
        sent_at: sentAt,
        client_id: this.snapshot.clientId,
        page_session_id: this.snapshot.pageSessionId,
      }),
    );
  }

  private expirePending() {
    const now = Date.now();
    for (const [sequence, pending] of this.pending) {
      if (now - pending.sentAt < RTT_OBSERVATION_TIMEOUT_MS) continue;
      this.pending.delete(sequence);
      this.record(null, now);
    }
  }

  private receive(data: unknown, socket: WebSocket) {
    if (this.socket !== socket || typeof data !== 'string') return;
    let message: any;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message?.type !== 'pong') return;
    const sequence = Number(message.seq);
    const pending = this.pending.get(sequence);
    if (!pending) return;
    const receivedAt = Date.now();
    this.pending.delete(sequence);
    this.lastMessageAt = receivedAt;
    const rttMs = receivedAt - pending.sentAt;
    this.record(rttMs, receivedAt);
  }

  private record(rttMs: number | null, at: number) {
    const cutoff = at - HISTORY_MS;
    const samples = [...this.snapshot.samples, { at, rttMs }].filter(
      (sample) => sample.at >= cutoff,
    );
    const isSuccess = (sample: NetworkSample) =>
      sample.rttMs !== null && sample.rttMs <= SUCCESS_THRESHOLD_MS;
    const valid = samples.flatMap((sample) => (sample.rttMs === null ? [] : [sample.rttMs]));
    const recent = samples.slice(-STATUS_WINDOW_SAMPLES);
    const recentValid = recent.flatMap((sample) =>
      sample.rttMs === null ? [] : [sample.rttMs],
    );
    const recentSuccesses = recent.filter(isSuccess).length;
    let consecutiveLosses = 0;
    for (let index = recent.length - 1; index >= 0 && !isSuccess(recent[index]); index--)
      consecutiveLosses++;
    let jitter: number | null = null;
    if (valid.length > 1) {
      let total = 0;
      for (let index = 1; index < valid.length; index++)
        total += Math.abs(valid[index] - valid[index - 1]);
      jitter = Math.round((total / (valid.length - 1)) * 10) / 10;
    }
    const p50 = percentile(recentValid, 0.5);
    const p95 = percentile(valid, 0.95);
    const lossRate = recent.length
      ? recent.filter((sample) => !isSuccess(sample)).length / recent.length
      : 0;
    let quality: NetworkQuality = 'checking';
    const disconnectedFor = this.disconnectedSince === null ? 0 : at - this.disconnectedSince;
    if (!this.online || (!this.snapshot.connected && disconnectedFor >= DISCONNECTED_GRACE_MS))
      quality = 'poor';
    else if (!this.snapshot.connected) quality = 'fair';
    else if (consecutiveLosses >= DISCONNECTED_GRACE_MS / PING_INTERVAL_MS) quality = 'poor';
    else if (recent.length >= STATUS_WINDOW_SAMPLES)
      quality =
        recentSuccesses === STATUS_WINDOW_SAMPLES ? 'good' : recentSuccesses >= 8 ? 'fair' : 'poor';
    else if (recentSuccesses < recent.length) quality = 'fair';
    this.emit({
      quality,
      samples,
      currentRttMs: rttMs,
      rttP50Ms: p50,
      rttP95Ms: p95,
      jitterMs: jitter,
      lossRate,
      recentSuccesses,
      recentSamples: recent.length,
      recentSuccessRate: recent.length ? recentSuccesses / recent.length : 0,
      consecutiveLosses,
      lastSuccessAt:
        rttMs !== null && rttMs <= SUCCESS_THRESHOLD_MS ? at : this.snapshot.lastSuccessAt,
    });
  }

  private emit(patch: Partial<NetworkProbeSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}
