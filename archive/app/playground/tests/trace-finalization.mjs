import assert from 'node:assert/strict';
import { NetworkTrace } from '../../shared/core/network-trace.js';
import { TraceUploader } from '../../shared/core/trace-uploader.js';
import { finalizePlayback, waitForSocketClose } from '../../shared/core/session-finalization.js';
import { RealtimeSession } from '../../shared/duplex/lib/realtime-session.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const ack = body => {
  const parsed = JSON.parse(body);
  return { ok: true, json: async () => ({ accepted_batch_id: parsed.batch_id, ack_seq: parsed.last_seq }) };
};
const trace = id => new NetworkTrace({ traceId: id, uploadUrl: 'http://localhost/trace' });
const checkComplete = value => {
  const exported = value.export();
  assert.equal(exported.finalized, true);
  assert.equal(exported.finalization.complete, true);
  assert.deepEqual(exported.finalization.reasons, []);
  assert.equal(exported.upload.acknowledged_seq, exported.events.length);
  assert.equal(exported.upload.events_attempted, exported.events.length);
  assert.equal(exported.upload.queued_events + exported.upload.pending_events, 0);
};

// A failed last request must retry the identical batch; the snapshot is not
// complete until the matching ACK has been read.
const retry = trace('retry');
const sent = []; let attempts = 0;
retry.uploader.fetch = async (_url, options) => {
  sent.push(options.body); await delay(15);
  if (++attempts === 1) throw new Error('temporary offline');
  return ack(options.body);
};
retry.record('ws_closed');
const finishing = retry.finalize({ timeoutMs: 1000, retryMs: 5 });
assert.equal(retry.finalized, false);
await finishing;
assert.equal(sent[0], sent[1]);
checkComplete(retry);

// An exhausted foreground deadline retains the pending batch for manual and
// background retry, while the exported result explicitly remains incomplete.
const offline = trace('offline');
offline.uploader.fetch = async () => { throw new Error('offline'); };
offline.record('ws_closed');
await offline.finalize({ timeoutMs: 40, retryMs: 5 });
assert.equal(offline.export().finalization.complete, false);
assert.ok(offline.export().finalization.reasons.includes('upload_incomplete'));
assert.equal(offline.uploader.stats().pending_events, 1);
assert.equal(offline.uploader.stopped, false);
const pendingBody = offline.uploader.pending.body;
offline.uploader.fetch = async (_url, options) => { assert.equal(options.body, pendingBody); return ack(options.body); };
await offline.finalize({ timeoutMs: 100 });
checkComplete(offline);

// A late lifecycle event reopens delivery instead of being dropped after stop.
offline.uploader.fetch = async (_url, options) => ack(options.body);
offline.record('late_socket_closed');
await delay(10);
await offline.finalize({ timeoutMs: 100 });
checkComplete(offline);

const stalled = new TraceUploader({ url: 'http://localhost/trace', traceId: 'stall', connectionId: 'stall', autoStart: false,
  fetchImpl: async () => new Promise(() => {}) });
stalled.requestTimeoutMs = 20;
stalled.enqueue({ event: 'ws_closed', mono_ns: 1 });
const before = performance.now();
assert.equal(await stalled.finish({ timeoutMs: 45, retryMs: 1 }), false);
assert.ok(performance.now() - before < 300, 'hung fetch must not hang lifecycle');
assert.equal(stalled.stats().pending_events, 1);
await stalled.stop();

// File replay: wait for transport first (which may append the last frame), then
// drain the updated playback tail, then stop recorder/context, then upload ACK.
const lifecycle = trace('lifecycle');
const order = [];
lifecycle.uploader.fetch = async (_url, options) => { order.push('ack'); return ack(options.body); };
const context = { state: 'running', currentTime: 0, sampleRate: 48000,
  close: async () => { order.push('context'); context.state = 'closed'; } };
const player = { ctx: context, _contextId: 'context', nextTime: .1,
  endTurn: () => order.push('endTurn'), stop: () => order.push('stop'),
  stopRenderedRecording: async () => { order.push('recorder'); return new Blob(['audio']); } };
const transport = (async () => {
  await delay(20); player.nextTime = .2; lifecycle.record('ws_closed'); order.push('transport');
  await delay(25); context.currentTime = .2; return { complete: true };
})();
const playback = finalizePlayback({ player, trace: lifecycle, transportClosed: transport, drain: true, drainTimeoutMs: 200 });
await delay(10); assert.equal(order.includes('recorder'), false);
assert.ok((await playback).size > 0);
assert.ok(order.indexOf('transport') < order.indexOf('recorder'));
assert.ok(order.indexOf('recorder') < order.indexOf('context'));
assert.ok(order.indexOf('context') < order.indexOf('ack'));
checkComplete(lifecycle);

// Socket close is independently bounded, and timeout is visible in the trace.
class Socket extends EventTarget {
  static OPEN = 1;
  readyState = 1;
  close() { this.closeCalls = (this.closeCalls || 0) + 1; }
  finish() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
const never = new Socket();
const neverTrace = new NetworkTrace({ traceId: 'never' });
assert.equal((await waitForSocketClose(never, neverTrace, { forceAfterMs: 5, timeoutMs: 20 })).complete, false);
assert.equal(never.closeCalls, 1);
assert.ok(neverTrace.export().finalization.reasons.includes('transport_close_timeout'));

// Exercise ordinary.stop itself: terminal business metadata and socket close
// arrive after stop(), are retained, and a draining stop does not cut audio.
globalThis.WebSocket = Socket;
const ordinaryTrace = trace('ordinary');
ordinaryTrace.uploader.fetch = async (_url, options) => ack(options.body);
const ordinary = new RealtimeSession('test', { trace: ordinaryTrace });
const socket = new Socket();
ordinary.ws = socket; ordinary._started = true;
ordinary.audioPlayer = { stop: () => { throw new Error('draining stop cut the tail'); } };
socket.send = wire => {
  assert.equal(JSON.parse(wire).type, 'session.close');
  setTimeout(() => {
    socket.onmessage({ data: JSON.stringify({ type: 'session.closed', session_id: 'sess_test' }) });
    ordinaryTrace.record('ws_closed'); socket.finish();
  }, 15);
};
await ordinary.stop({ drain: true });
assert.ok(ordinaryTrace.events.some(e => e.frame_type === 'session.closed'));
assert.ok(ordinaryTrace.events.some(e => e.event === 'transport_close_settled'));
await ordinaryTrace.finalize(); checkComplete(ordinaryTrace);

console.log('trace finalization: delayed/failed ACK retry, retained timeout, hung fetch, late events, transport→tail→recording→context→ACK, ordinary stop race passed');
