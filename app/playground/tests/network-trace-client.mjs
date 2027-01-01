import assert from 'node:assert/strict';
import { NetworkTrace } from '../../shared/core/network-trace.js';
import { AudioPlayer } from '../../shared/core/audio-player.js';

globalThis.location = { href: 'https://example.test/?page_session_id=page_1' };
globalThis.performance = { now: (() => { let time = 10; return () => time++; })() };

const bounded = new NetworkTrace({ traceId: 'trace_test', pageSessionId: 'page_1' });
for (let i = 0; i < 5000; i++) bounded.record('test_event', { direction: 'up', local_frame_seq: i + 1, payload: 'must-not-be-recorded' });
const boundedExport = bounded.export();
assert.ok(boundedExport.events.length <= 4096);
assert.ok(boundedExport.events.length > 0);
assert.ok(boundedExport.retention.dropped_events > 0);
assert.ok(boundedExport.events.every((event) => !('payload' in event)));
assert.ok(!JSON.stringify(boundedExport).includes('must-not-be-recorded'));
assert.equal(boundedExport.events[0].schema, 'network-trace.v1');
assert.equal(boundedExport.events[0].page_session_id, 'page_1');

class FakeAudioContext {
  static current = null;
  constructor() { this.sampleRate = 24000; this.currentTime = 0; this.state = 'running'; this.destination = {}; FakeAudioContext.current = this; }
  createBuffer(_channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { duration: length / sampleRate, getChannelData: () => data };
  }
  createBufferSource() { return { connect() {}, start() {}, stop() {}, disconnect() {} }; }
  addEventListener(event, cb) { if (event === 'statechange') this.onStateChange = cb; }
  resume() { this.state = 'running'; return Promise.resolve(); }
}
globalThis.AudioContext = FakeAudioContext;
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);

const trace = new NetworkTrace({ traceId: 'trace_gap', pageSessionId: 'page_1' });
const gapCallbacks = [];
const player = new AudioPlayer({ outputSampleRate: 24000, getPlaybackDelayMs: () => 0, trace });
player.onGap = info => gapCallbacks.push(info);
player.init();
assert.ok(trace.events.some(e => e.event === 'audio_context_created' && e.state === 'running' && e.ctx_s === 0));
FakeAudioContext.current.state = 'suspended';
FakeAudioContext.current.onStateChange();
assert.ok(trace.events.some(e => e.event === 'audio_context_state' && e.state === 'suspended'));
FakeAudioContext.current.state = 'running';
player.beginTurn();
const pcm = new Float32Array(2400);
const audio = Buffer.from(pcm.buffer).toString('base64');
player.playChunk(audio, 11, { localFrameSeq: 2, relatedFrameId: 'out_2', frameType: 'response.output_audio.delta' });
FakeAudioContext.current.currentTime = 0.2;
player.playChunk(audio, 12, { localFrameSeq: 3, relatedFrameId: 'out_3', frameType: 'response.output_audio.delta' });
const events = trace.export().events;
const scheduled = events.filter(event => event.event === 'playback_scheduled');
assert.equal(scheduled[0].ctx_s, 0, 'schedule retains actual current context time');
assert.equal(scheduled[1].ctx_s, 0.2, 'schedule records the current clock, independently of timeline start');
const gapMs = (scheduled[1].start_ctx_s - scheduled[0].end_ctx_s) * 1000;
assert.equal(scheduled[1].related_frame_id, 'out_3');
assert.ok(gapMs > 90 && gapMs < 110, `expected about 100 ms gap, got ${gapMs}`);
await new Promise(resolve => setTimeout(resolve, 1));
assert.equal(gapCallbacks.length, 1, 'existing asynchronous UI gap callback is preserved');
assert.equal(gapCallbacks[0].gap_ms, gapMs, 'UI callback agrees with the gap derived from atomic schedule intervals');
assert.ok(!events.some(event => event.event === 'playback_schedule_gap'), 'trace retains atomic schedules instead of derived gap events');
assert.ok(events.some((event) => event.event === 'playback_scheduled' && event.audio_samples === 2400));
assert.ok(events.some((event) => event.event === 'audio_decode_done' && event.sample_rate === 24000));
assert.ok(!JSON.stringify(trace.export()).includes(audio));
const tracedGapCount = player.gapCount;
const tracedShift = player.totalShiftMs;
const tracedCursor = player.nextTime;
const baselinePlayer = new AudioPlayer({ outputSampleRate: 24000, getPlaybackDelayMs: () => 0 });
baselinePlayer.init();
baselinePlayer.beginTurn();
baselinePlayer.playChunk(audio, 11);
FakeAudioContext.current.currentTime = 0.2;
baselinePlayer.playChunk(audio, 12);
assert.equal(tracedGapCount, baselinePlayer.gapCount, 'tracing preserves gap count');
assert.equal(tracedShift, baselinePlayer.totalShiftMs, 'tracing preserves scheduled time shifts');
assert.equal(tracedCursor, baselinePlayer.nextTime, 'tracing preserves the playback cursor');
player.stop();
assert.ok(trace.events.some(e => e.event === 'playback_timeline_clear' && e.reason === 'session_stop'));
baselinePlayer.stop();

const immediatePlayer = new AudioPlayer({ outputSampleRate: 24000, getPlaybackDelayMs: () => 60000 });
immediatePlayer.init();
immediatePlayer.beginTurn();
FakeAudioContext.current.currentTime = 5;
immediatePlayer.playChunk(audio, 20);
assert.equal(immediatePlayer.playing, false, 'queued chunk waits for the playback delay by default');
assert.equal(immediatePlayer.startPending(), true, 'startPending bypasses the playback delay');
assert.equal(immediatePlayer.playing, true, 'buffered chunk starts immediately');
assert.ok(immediatePlayer.nextTime > 5, 'immediate playback advances the timeline');
assert.equal(immediatePlayer.startPending(), false, 'startPending is a no-op once playing');
immediatePlayer.stop();
console.log('network trace client checks passed');

let observerInstance;
globalThis.PerformanceObserver = class {
  static supportedEntryTypes = ['longtask'];
  constructor(callback) { this.callback = callback; observerInstance = this; }
  observe() {}
  takeRecords() { return [{ startTime: 15, duration: 700, name: 'must-not-record-task-name' }]; }
  disconnect() { this.disconnected = true; }
};
const longTaskTrace = new NetworkTrace({ traceId: 'longtask_test' });
longTaskTrace.stop();
assert.ok(observerInstance.disconnected);
const longTaskEvent = longTaskTrace.events.find(e => e.event === 'main_thread_longtask');
assert.equal(longTaskEvent.start_mono_ns, 15000000);
assert.equal(longTaskEvent.duration_ns, 700000000);
assert.ok(!JSON.stringify(longTaskTrace.export()).includes('must-not-record-task-name'));
console.log('longtask metadata and observer cleanup checks passed');

const timestampTrace = new NetworkTrace({ traceId: 'timestamp_test' });
const entryTimestamp = Math.round(performance.now() * 1e6);
assert.equal(timestampTrace.record('receive', {}, entryTimestamp).mono_ns, entryTimestamp);
const rejected = timestampTrace.record('receive', {}, Number.MAX_SAFE_INTEGER);
assert.notEqual(rejected.mono_ns, Number.MAX_SAFE_INTEGER);
console.log('validated local receive timestamp checks passed');

const { RealtimeSession } = await import('../../shared/duplex/lib/realtime-session.js');
const receiveTrace = new NetworkTrace({traceId:'ordinary_receive_test'});
const receiveSession = new RealtimeSession('test',{trace:receiveTrace});
assert.equal(receiveSession._receive('{"type":"session.queue_done"}',1000000).traceFrameSeq,1);
assert.throws(()=>receiveSession._receive('{invalid-json',2000000),SyntaxError);
assert.equal(receiveTrace.events.at(-1).frame_type,'unparsed');
assert.equal(receiveTrace.events.at(-1).local_frame_seq,2);
assert.equal(receiveSession._receive('{"type":"response.metrics"}',3000000).traceFrameSeq,3);
receiveTrace.finalize();
console.log('ordinary malformed JSON retains receive ordinal and original exception');
