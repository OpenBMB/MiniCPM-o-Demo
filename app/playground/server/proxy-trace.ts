import { appendFile, mkdirSync, writeFile } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

type TraceSink = ((event: Record<string, unknown>) => void) & { drain: () => Promise<void>; stats: () => Record<string, number> };
type SocketLike = { on: (event: string, listener: (...args: any[]) => void) => any; write: (...args: any[]) => any; __o5TraceAttached?: boolean; __o5TraceWriteWrapped?: boolean; localAddress?: string; localPort?: number; remoteAddress?: string; remotePort?: number };
const monoNs = () => process.hrtime.bigint().toString();
const safeId = (value: string | null) => value && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : undefined;

/** Bounded asynchronous metadata sink; disk errors and overflow never block traffic. */
export function makeSink(env: Record<string, string>): TraceSink | null {
  if (env.PLAYGROUND_PROXY_TRACE !== '1') return null;
  const path = env.PLAYGROUND_PROXY_TRACE_PATH || '/tmp/minicpm-o-app-proxy-trace.jsonl';
  try { mkdirSync(dirname(path), { recursive: true }); } catch { return null; }
  const maxQueue = Math.max(1024, Number(env.PLAYGROUND_PROXY_TRACE_QUEUE_BYTES) || 1024 * 1024);
  const maxFile = Math.max(1024, Number(env.PLAYGROUND_PROXY_TRACE_MAX_BYTES) || 64 * 1024 * 1024);
  let queue: string[] = [], queuedBytes = 0, writtenBytes = 0, droppedEvents = 0, failedWrites = 0, writing = false;
  const waiters: (() => void)[] = [];
  const flush = () => {
    if (writing) return;
    if (!queue.length) { while (waiters.length) waiters.shift()!(); return; }
    const batch = queue.join(''); queue = []; queuedBytes = 0; writing = true;
    appendFile(path, batch, 'utf8', error => {
      writing = false;
      if (error) failedWrites++;
      else writtenBytes += Buffer.byteLength(batch);
      flush();
    });
  };
  const sink = ((event: Record<string, unknown>) => {
    try {
      const line = JSON.stringify({ ...event, sink_dropped_events: droppedEvents, sink_failed_writes: failedWrites }) + '\n';
      const size = Buffer.byteLength(line);
      // Count in-flight bytes conservatively as one queue allowance. File budget
      // includes all accepted bytes, so a stalled disk cannot exceed the limit.
      if (queuedBytes + size > maxQueue || acceptedBytes + size > maxFile) { droppedEvents++; return; }
      queue.push(line); queuedBytes += size; acceptedBytes += size;
      if (!scheduled) { scheduled = true; setImmediate(() => { scheduled = false; flush(); }); }
    } catch { droppedEvents++; }
  }) as TraceSink;
  let acceptedBytes = 0, scheduled = false;
  sink.stats = () => ({ queued_bytes: queuedBytes, accepted_bytes: acceptedBytes, written_bytes: writtenBytes, dropped_events: droppedEvents, failed_writes: failedWrites });
  sink.drain = async () => {
    await new Promise<void>(resolve => { waiters.push(resolve); flush(); });
    // A bounded sidecar remains visible even after the main file budget is
    // exhausted. It contains counters only, never traffic or user content.
    await new Promise<void>(resolve => writeFile(path + '.status.json', JSON.stringify(sink.stats()), () => resolve()));
  };
  return sink;
}

type Frame = { bytes: number; payload_bytes: number; opcode: number; fin: boolean; rsv1: boolean; message_seq?: number; masked: boolean; frame_seq: number; byte_start: number; byte_end: number; stream_byte_start: number; stream_byte_end: number; started_mono_ns: string; mono_ns: string };
/** Header-only RFC6455 parser. Completion is emitted only after all payload bytes. */
export class FrameParser {
  private handshake = Buffer.alloc(0);
  private ready: boolean;
  private header = Buffer.alloc(0);
  private remaining = 0;
  private streamOffset = 0;
  private wsOffset = 0;
  private seq = 0;
  private messageSeq = 0;
  private current: Frame | null = null;
  private frameStart = 0;
  private frameStreamStart = 0;
  private started = '';
  private readonly emit: (event: 'frame_started' | 'frame_completed', frame: Frame) => void;
  constructor(emit: (event: 'frame_started' | 'frame_completed', frame: Frame) => void, skipHttpHandshake = true) { this.emit = emit; this.ready = !skipHttpHandshake; }
  feed(chunk: Buffer) {
    if (!this.ready) {
      this.handshake = Buffer.concat([this.handshake, chunk]);
      const end = this.handshake.indexOf('\r\n\r\n');
      if (end < 0) { if (this.handshake.length > 65536) { this.ready = false; this.handshake = Buffer.alloc(0); } return; }
      this.streamOffset += end + 4;
      chunk = this.handshake.subarray(end + 4); this.handshake = Buffer.alloc(0); this.ready = true;
    }
    let offset = 0;
    const consume = (n: number) => { offset += n; this.streamOffset += n; this.wsOffset += n; };
    while (offset < chunk.length) {
      if (this.current) {
        const take = Math.min(this.remaining, chunk.length - offset); consume(take); this.remaining -= take;
        if (this.remaining === 0) { this.emit('frame_completed', { ...this.current, mono_ns: monoNs() }); this.current = null; }
        continue;
      }
      if (!this.header.length) { this.frameStart = this.wsOffset; this.frameStreamStart = this.streamOffset; this.started = monoNs(); }
      const needed = this.header.length < 2 ? 2 : 2 + ((this.header[1] & 127) === 126 ? 2 : (this.header[1] & 127) === 127 ? 8 : 0) + (this.header[1] & 128 ? 4 : 0);
      const take = Math.min(needed - this.header.length, chunk.length - offset);
      this.header = Buffer.concat([this.header, chunk.subarray(offset, offset + take)]); consume(take);
      if (this.header.length < needed || this.header.length < 2) continue;
      const marker = this.header[1] & 127;
      const fullNeeded = 2 + (marker === 126 ? 2 : marker === 127 ? 8 : 0) + (this.header[1] & 128 ? 4 : 0);
      if (this.header.length < fullNeeded) continue;
      const payload = marker === 126 ? this.header.readUInt16BE(2) : marker === 127 ? Number(this.header.readBigUInt64BE(2)) : marker;
      if (!Number.isSafeInteger(payload)) return;
      const bytes = fullNeeded + payload;
      const frame: Frame = { bytes, payload_bytes: payload, opcode: this.header[0] & 15, fin: !!(this.header[0] & 128), rsv1: !!(this.header[0] & 64), message_seq: (this.header[0] & 15) === 0 ? this.messageSeq || undefined : (this.header[0] & 15) <= 2 ? ++this.messageSeq : undefined, masked: !!(this.header[1] & 128), frame_seq: ++this.seq, byte_start: this.frameStart, byte_end: this.frameStart + bytes, stream_byte_start: this.frameStreamStart, stream_byte_end: this.frameStreamStart + bytes, started_mono_ns: this.started, mono_ns: this.started };
      this.header = Buffer.alloc(0); this.emit('frame_started', frame); this.current = frame; this.remaining = payload;
      if (!payload) { this.emit('frame_completed', { ...frame, mono_ns: monoNs() }); this.current = null; }
    }
  }
}

function attachSocket(socket: SocketLike, receiveDirection: string, sendDirection: string, identity: Record<string, unknown>, sink: TraceSink, receiveSkipHttpHandshake = true, sendSkipHttpHandshake = true) {
  if (socket.__o5TraceAttached) return;
  socket.__o5TraceAttached = true;
  const record = (event: string, direction: string, frame: Frame) => sink({ schema: 'o5.proxy-trace.v2', node: 'o5-vite-proxy', ...identity, event, direction, ...frame });
  const incoming = new FrameParser((event, frame) => record(event, receiveDirection, frame), receiveSkipHttpHandshake);
  const outgoing = new FrameParser((event, frame) => record(event, sendDirection, frame), sendSkipHttpHandshake);
  socket.on('data', (chunk: Buffer) => { try { incoming.feed(chunk); } catch { /* fail open */ } });
  const original = socket.write;
  socket.write = function (...args: any[]) {
    try { if (Buffer.isBuffer(args[0])) outgoing.feed(args[0]); else if (typeof args[0] === 'string') outgoing.feed(Buffer.from(args[0])); } catch { /* fail open */ }
    return original.apply(this, args as never);
  };
  socket.__o5TraceWriteWrapped = true;
  socket.on('connect', () => sink({ schema: 'o5.proxy-trace.v2', node: 'o5-vite-proxy', ...identity, event: 'socket_connected', direction: sendDirection, mono_ns: monoNs(), local_port: socket.localPort, remote_port: socket.remotePort }));
}

export function configureProxyTrace(proxy: any, env: Record<string, string>) {
  const sink = makeSink(env); if (!sink) return;
  proxy.on('close', () => { void sink.drain(); });
  proxy.on('proxyReqWs', (proxyReq: any, req: any, socket: SocketLike) => {
    let traceId: string | undefined;
    try { traceId = safeId(new URL(req?.url || '/', 'http://localhost').searchParams.get('trace_id')); } catch { /* omit invalid identity */ }
    const identity = { connection_id: randomUUID(), trace_id: traceId };
    sink({ schema: 'o5.proxy-trace.v2', node: 'o5-vite-proxy', ...identity, event: 'connection_open', mono_ns: monoNs(), client_port: socket.remotePort, server_port: socket.localPort });
    attachSocket(socket, 'browser_to_proxy', 'proxy_to_browser', identity, sink, false, true);
    proxyReq?.on?.('socket', (upstream: SocketLike) => attachSocket(upstream, 'upstream_to_proxy', 'proxy_to_upstream', identity, sink));
    let closed = false;
    socket.on('close', () => {
      if (closed) return; closed = true;
      sink({ schema: 'o5.proxy-trace.v2', node: 'o5-vite-proxy', ...identity, event: 'connection_close', mono_ns: monoNs(), sink_status: sink.stats() });
      void sink.drain();
    });
  });
}
