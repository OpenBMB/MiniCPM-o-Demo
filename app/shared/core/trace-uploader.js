const ID = /^[A-Za-z0-9._:-]{1,160}$/;
const FIELDS = new Set(['schema', 'trace_id', 'page_session_id', 'client_id', 'api_session_id',
  'node', 'instance_id', 'connection_id', 'event', 'mono_ns', 'direction', 'local_frame_seq',
  'related_frame_id', 'input_id', 'unit_index', 'tool_call_id', 'frame_kind', 'frame_type', 'bytes', 'audio_samples',
  'sample_rate', 'start_ctx_s', 'end_ctx_s', 'duration_ns', 'audio_context_id', 'state',
  'reason', 'ctx_s', 'start_mono_ns']);

/** Opt-in side channel. No send/receive/playback operation awaits this object. */
export class TraceUploader {
  constructor({ url, traceId, connectionId, fetchImpl = globalThis.fetch?.bind(globalThis),
    intervalMs = 5000, maxEvents = 512, maxBytes = 1024 * 1024, batchEvents = 64,
    batchBytes = 60 * 1024, autoStart = true } = {}) {
    const parsed = new URL(url, globalThis.location?.href || 'http://localhost');
    if (globalThis.location && parsed.origin !== globalThis.location.origin) throw new Error('Trace upload must be same-origin');
    if (!ID.test(traceId || '') || !ID.test(connectionId || '')) throw new Error('Invalid trace identity');
    this.url = parsed.toString(); this.traceId = traceId; this.connectionId = connectionId;
    this.fetch = fetchImpl; this.maxEvents = maxEvents; this.maxBytes = maxBytes;
    this.batchEvents = batchEvents; this.batchBytes = batchBytes;
    this.queue = []; this.bytes = 0; this.sequence = 0; this.dropped = 0;
    this.acknowledged = 0; this.pending = null; this.inFlight = null; this.stopped = false;
    this.disabled = false;
    this.autoStart = autoStart; this.intervalMs = intervalMs;
    this.requestTimeoutMs = 1500;
    this.onPageHide = () => { void this.flush({ keepalive: true }); };
    if (autoStart) this._start();
  }

  _start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.flush(); }, this.intervalMs);
    globalThis.addEventListener?.('pagehide', this.onPageHide);
  }

  enqueue(event) {
    // The deployment may not configure trace storage (404); keep the session
    // lifecycle free of repeated upload retries once that is known.
    if (this.disabled) return;
    // A late transport/context event invalidates an earlier completed snapshot.
    // Retain it and restart delivery instead of silently dropping it after stop.
    if (this.stopped) { this.stopped = false; if (this.autoStart) this._start(); }
    const row = {};
    for (const [key, value] of Object.entries(event)) {
      if (!FIELDS.has(key)) continue;
      if (typeof value === 'string' && ID.test(value)) row[key] = value;
      else if (typeof value === 'number' && Number.isFinite(value) && value >= 0) row[key] = value;
    }
    row.trace_id = this.traceId; row.connection_id = this.connectionId;
    row.node = 'browser'; row.schema = 'network-trace.v1'; row.event_seq = ++this.sequence;
    const line = JSON.stringify(row); const size = new TextEncoder().encode(line).length;
    if (!row.event || size > this.batchBytes - 1024) { this.dropped++; return; }
    while (this.queue.length && (this.queue.length >= this.maxEvents || this.bytes + size > this.maxBytes)) {
      this.bytes -= this.queue.shift().size; this.dropped++;
    }
    if (size > this.maxBytes) { this.dropped++; return; }
    this.queue.push({ row, size }); this.bytes += size;
  }

  stats() { return { queued_events: this.queue.length, pending_events: this.pending?.rows.length || 0,
    dropped_events: this.dropped, acknowledged_seq: this.acknowledged, events_attempted: this.sequence }; }

  flush({ keepalive = false } = {}) {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this._flush(keepalive).catch(() => false).finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  async _flush(keepalive) {
    if (!this.fetch) return false;
    while (this.pending || this.queue.length) {
      if (!this.pending) {
        const rows = []; let bytes = 0;
        while (this.queue.length && rows.length < this.batchEvents && bytes + this.queue[0].size <= this.batchBytes - 1024) {
          const item = this.queue.shift(); this.bytes -= item.size; bytes += item.size; rows.push(item.row);
        }
        const first = rows[0].event_seq, last = rows.at(-1).event_seq;
        const batchId = `${first}-${last}`;
        this.pending = { rows, last, batchId, body: JSON.stringify({ schema: 'network-trace-upload.v1',
          trace_id: this.traceId, connection_id: this.connectionId, batch_id: batchId,
          first_seq: first, last_seq: last, dropped_events: this.dropped, events: rows }) };
      }
      const batch = this.pending;
      const controller = new AbortController();
      let timer;
      try {
        const request = (async () => {
          const response = await this.fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: batch.body, credentials: 'same-origin', keepalive, cache: 'no-store', signal: controller.signal });
          if (response.status === 404) {
            // Diagnostics storage is disabled on this deployment.
            this.disabled = true;
            this.queue = []; this.bytes = 0; this.pending = null;
            this.acknowledged = this.sequence;
            return true;
          }
          return response.ok ? response.json() : null;
        })();
        const ack = await Promise.race([request, new Promise(resolve => {
          timer = setTimeout(() => { controller.abort(); resolve(null); }, this.requestTimeoutMs);
        })]);
        if (this.disabled) return true;
        if (!ack) return false;
        if (ack.accepted_batch_id !== batch.batchId || ack.ack_seq !== batch.last) return false;
      } catch { return false; }
      finally { clearTimeout(timer); }
      this.acknowledged = batch.last; this.pending = null;
      // Browsers impose a shared keepalive byte budget. At unload only one
      // bounded batch is attempted; a normal live flush drains further batches.
      if (keepalive) return true;
    }
    return true;
  }

  /** Bounded foreground retries. Failed batches remain byte-identical and queued. */
  async finish({ timeoutMs = 5000, retryMs = 150 } = {}) {
    const deadline = performance.now() + timeoutMs;
    while (true) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) return false;
      let timer;
      const flushed = await Promise.race([this.flush(), new Promise(resolve => {
        timer = setTimeout(() => resolve(false), remaining);
      })]);
      clearTimeout(timer);
      if (flushed && !this.queue.length && !this.pending) {
        this.stopped = true; clearInterval(this.timer); this.timer = null;
        globalThis.removeEventListener?.('pagehide', this.onPageHide);
        return this.dropped === 0 && this.acknowledged === this.sequence;
      }
      const pause = Math.min(retryMs, deadline - performance.now());
      if (pause <= 0) return false;
      await new Promise(resolve => setTimeout(resolve, pause));
    }
  }

  stop() {
    if (this.stopped) return this.inFlight || Promise.resolve(true);
    this.stopped = true; clearInterval(this.timer); this.timer = null;
    globalThis.removeEventListener?.('pagehide', this.onPageHide);
    return this.flush({ keepalive: true });
  }
}
