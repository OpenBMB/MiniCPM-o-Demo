import { TraceUploader } from './trace-uploader.js';

const MAX_EVENTS = 4096;
const MAX_BYTES = 1024 * 1024;

const ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function safeId(value) {
  return typeof value === 'string' && ID_RE.test(value) ? value : '';
}

/** Bounded, metadata-only trace for one browser WebSocket session. */
export class NetworkTrace {
  constructor({ traceId = crypto.randomUUID(), pageSessionId = '', clientId = '', connectionId = crypto.randomUUID(), uploadUrl = '' } = {}) {
    this.traceId = safeId(traceId) || crypto.randomUUID();
    this.pageSessionId = safeId(pageSessionId);
    this.clientId = safeId(clientId);
    this.connectionId = safeId(connectionId) || crypto.randomUUID();
    this.apiSessionId = '';
    this.instanceId = safeId(globalThis.__o5PageInstanceId) || crypto.randomUUID();
    this.events = [];
    this.finalized = false;
    this.finalization = { state: 'active', complete: false, reasons: [] };
    this._finalizePromise = null;
    this._revision = 0;
    this.bytes = 0;
    this.localFrameSeq = { up: 0, down: 0 };
    this.droppedEvents = 0;
    this.longTaskObserver = null;
    this.uploader = uploadUrl ? new TraceUploader({ url: uploadUrl, traceId: this.traceId, connectionId: this.connectionId }) : null;
    // Optional browser support: metadata only, no attribution or task names.
    if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
      try {
        this.longTaskObserver = new PerformanceObserver(list => this._recordLongTasks(list.getEntries()));
        this.longTaskObserver.observe({ type: 'longtask', buffered: false });
      } catch { this.longTaskObserver = null; }
    }
  }

  _recordLongTasks(entries) {
    for (const entry of entries) this.record('main_thread_longtask', {
      start_mono_ns: Math.round(entry.startTime * 1e6),
      duration_ns: Math.round(entry.duration * 1e6),
    });
  }

  stop() {
    if (!this.longTaskObserver) return;
    this._recordLongTasks(this.longTaskObserver.takeRecords());
    this.longTaskObserver.disconnect();
    this.longTaskObserver = null;
  }

  // Observer stop is independent from final upload: playback/context teardown
  // can still record lifecycle events after a transport has stopped.
  markIncomplete(reason) {
    if (!this.finalization.reasons.includes(reason)) this.finalization.reasons.push(reason);
    this.finalization.complete = false;
  }

  finalize(options) {
    if (this._finalizePromise) return this._finalizePromise;
    this.stop(); this.finalized = false; this.finalization.state = 'pending';
    this._finalizePromise = (async () => {
      const revision = this._revision;
      const uploaded = this.uploader ? await this.uploader.finish(options) : true;
      const reasons = this.finalization.reasons.filter(reason => reason !== 'upload_incomplete');
      if (!uploaded) reasons.push('upload_incomplete');
      if (revision !== this._revision && this.uploader &&
          this.uploader.stats().acknowledged_seq !== this.uploader.stats().events_attempted)
        reasons.push('upload_incomplete');
      if (this.droppedEvents && !reasons.includes('retention_dropped')) reasons.push('retention_dropped');
      this.finalization = { state: reasons.length ? 'incomplete' : 'complete', complete: !reasons.length, reasons };
      this.finalized = true;
      return this.finalization;
    })().finally(() => { this._finalizePromise = null; });
    return this._finalizePromise;
  }

  setApiSessionId(value) {
    this.apiSessionId = safeId(value);
  }

  setConnectionIdentity({ pageSessionId, clientId } = {}) {
    if (pageSessionId) this.pageSessionId = safeId(pageSessionId) || this.pageSessionId;
    if (clientId) this.clientId = safeId(clientId) || this.clientId;
  }

  nextFrame(direction) {
    const key = direction === 'up' ? 'up' : 'down';
    this.localFrameSeq[key] += 1;
    return this.localFrameSeq[key];
  }

  record(event, fields = {}, receivedMonoNs) {
    this._revision++;
    const wasFinalized = this.finalized;
    if (wasFinalized) {
      this.finalized = false;
      this.finalization = { ...this.finalization, state: 'pending', complete: false };
    }
    const now = Math.round(performance.now() * 1e6);
    const timestamp = Number.isSafeInteger(receivedMonoNs) && receivedMonoNs >= 0 && receivedMonoNs <= now ? receivedMonoNs : now;
    const row = {
      schema: 'network-trace.v1',
      trace_id: this.traceId,
      page_session_id: this.pageSessionId || undefined,
      client_id: this.clientId || undefined,
      api_session_id: this.apiSessionId || undefined,
      node: 'browser',
      instance_id: this.instanceId,
      connection_id: this.connectionId,
      event,
      mono_ns: timestamp,
    };
    for (const key of ['direction', 'local_frame_seq', 'related_frame_id', 'input_id', 'tool_call_id', 'unit_index', 'frame_kind', 'audio_context_id', 'state', 'reason', 'ctx_s', 'start_mono_ns', 'frame_type', 'bytes', 'audio_samples', 'sample_rate', 'start_ctx_s', 'end_ctx_s', 'gap_ms', 'duration_ns']) {
      const value = fields[key];
      if (typeof value === 'string') row[key] = safeId(value) || (key === 'frame_type' ? value.slice(0, 96) : undefined);
      else if (typeof value === 'number' && Number.isFinite(value) && value >= 0) row[key] = value;
    }
    const size = new TextEncoder().encode(JSON.stringify(row)).byteLength;
    while (this.events.length >= MAX_EVENTS || this.bytes + size > MAX_BYTES) {
      const removed = this.events.shift();
      if (!removed) break;
      this.bytes -= removed._size;
      this.droppedEvents += 1;
    }
    Object.defineProperty(row, '_size', { value: size, enumerable: false });
    this.events.push(row);
    this.bytes += size;
    this.uploader?.enqueue(row);
    if (wasFinalized) queueMicrotask(() => { void this.finalize(); });
    return row;
  }

  export() {
    return {
      schema: 'network-trace.v1',
      trace_id: this.traceId,
      page_session_id: this.pageSessionId || null,
      client_id: this.clientId || null,
      api_session_id: this.apiSessionId || null,
      connection_id: this.connectionId,
      node: 'browser',
      instance_id: this.instanceId,
      clock: 'performance.now() converted to local nanoseconds; origin is page-local',
      retention: { max_events: MAX_EVENTS, max_bytes: MAX_BYTES, dropped_events: this.droppedEvents },
      finalized: this.finalized,
      finalization: { ...this.finalization, reasons: [...this.finalization.reasons] },
      upload: this.uploader?.stats() || null,
      events: this.events.map(({ _size, ...event }) => event),
    };
  }
}

export function tracePageSessionId() {
  try {
    return new URL(location.href).searchParams.get('page_session_id') || '';
  } catch {
    return '';
  }
}

export function withTraceId(url, trace) {
  const result = new URL(url, location.href);
  result.searchParams.set('trace_id', trace.traceId);
  return result.toString();
}
