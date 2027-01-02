import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.location = {
  pathname: '/',
  hash: '',
  href: 'https://example.test/',
  protocol: 'https:',
};

const sockets = [];
class FakeWebSocket extends EventTarget {
  static replyDelayMs = 20;
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url) {
    super();
    this.url = url;
    this.readyState = FakeWebSocket.CONNECTING;
    sockets.push(this);
    setTimeout(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.dispatchEvent(new Event('open'));
    }, 5);
  }

  send(raw) {
    const ping = JSON.parse(raw);
    this.lastPing = ping;
    setTimeout(() => {
      if (this.readyState === FakeWebSocket.OPEN)
        this.dispatchEvent(
          new MessageEvent('message', {
            data: JSON.stringify({ type: 'pong', seq: ping.seq, server_at: Date.now() }),
          }),
        );
    }, FakeWebSocket.replyDelayMs);
  }

  close() {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(new Event('close'));
  }
}
globalThis.WebSocket = FakeWebSocket;

const bundle = pathToFileURL(resolve('node_modules/.cache/o5-network-probe.mjs')).href;
const { NetworkProbe } = await import(bundle);
const relativeProbe = new NetworkProbe('/speed-probe');
const relativeUrl = new URL(relativeProbe.url);
assert.equal(relativeUrl.protocol, 'wss:');
assert.equal(relativeUrl.host, 'example.test');
assert.equal(relativeUrl.pathname, '/speed-probe');

const probe = new NetworkProbe('wss://probe.example.test/v1/probe');
const url = new URL(sockets[0]?.url || probe.url);
assert.ok(url.searchParams.get('client_id')?.startsWith('c_'));
assert.ok(url.searchParams.get('page_session_id')?.startsWith('p_'));

probe.start();
await new Promise((resolve) => setTimeout(resolve, 10_300));
let snapshot = probe.getSnapshot();
assert.equal(snapshot.quality, 'good');
assert.equal(snapshot.recentSamples, 10);
assert.equal(snapshot.recentSuccesses, 10);
assert.equal(snapshot.recentSuccessRate, 1);
assert.ok(snapshot.currentRttMs >= 0);
assert.ok(snapshot.rttP50Ms >= 0);
assert.equal(sockets.at(-1).lastPing.client_id, snapshot.clientId);
assert.equal(sockets.at(-1).lastPing.page_session_id, snapshot.pageSessionId);

probe.setVisible(false);
await new Promise((resolve) => setTimeout(resolve, 1_250));
assert.equal(
  probe.getSnapshot().samples.length,
  0,
  'a hidden tab must not accrue fake packet loss',
);
probe.setVisible(true);
await new Promise((resolve) => setTimeout(resolve, 2_300));
snapshot = probe.getSnapshot();
assert.ok(snapshot.samples.length >= 2, 'probe resumes with a fresh visible window');
probe.stop();

FakeWebSocket.replyDelayMs = 750;
const slowProbe = new NetworkProbe('wss://probe.example.test/v1/probe');
slowProbe.start();
await new Promise((resolve) => setTimeout(resolve, 1_150));
const slowSnapshot = slowProbe.getSnapshot();
assert.ok(slowSnapshot.currentRttMs > 50, 'slow RTT remains visible past one heartbeat interval');
assert.ok(slowSnapshot.rttP50Ms > 50, 'P50 includes slow RTT samples');
assert.equal(slowSnapshot.recentSuccesses, 0, 'RTT over 50 ms is not successful');
slowProbe.stop();

console.log(
  JSON.stringify({
    quality: snapshot.quality,
    samples: snapshot.samples.length,
    recent: `${snapshot.recentSuccesses}/${snapshot.recentSamples}`,
    p50: snapshot.rttP50Ms,
    p95: snapshot.rttP95Ms,
    jitter: snapshot.jitterMs,
    loss: snapshot.lossRate,
  }),
);
