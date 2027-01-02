import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ID = /^[A-Za-z0-9._:-]{1,160}$/;
const FIELDS = new Set(['schema', 'trace_id', 'page_session_id', 'client_id', 'api_session_id',
  'node', 'instance_id', 'connection_id', 'event', 'mono_ns', 'direction', 'local_frame_seq',
  'related_frame_id', 'input_id', 'unit_index', 'tool_call_id', 'frame_kind', 'frame_type', 'bytes', 'audio_samples',
  'sample_rate', 'start_ctx_s', 'end_ctx_s', 'duration_ns', 'audio_context_id', 'state',
  'reason', 'ctx_s', 'start_mono_ns', 'event_seq']);
const endpoint = '/api/diagnostics/client-trace';
type Environment = Record<string, string | undefined>;
const filePart = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');

/** Only accepts allow-listed browser metadata, with disk/retention bounds. */
export function clientTraceHandler(env: Environment = process.env) {
  const directory = env.PLAYGROUND_CLIENT_TRACE_DIR;
  const maxBytes = 64 * 1024;
  const totalCap = Number(env.PLAYGROUND_CLIENT_TRACE_MAX_BYTES) || 512 * 1024 * 1024;
  const traceCap = 8 * 1024 * 1024;
  const maxFiles = 10_000;
  const retentionMs = 7 * 24 * 3600 * 1000;
  let serial: Promise<unknown> = Promise.resolve();
  let active = 0;
  let files: { name: string; bytes: number; mtime: number }[] | null = null;
  const json = (res: ServerResponse, status: number, value: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  async function store(body: any, encoded: string) {
    await mkdir(directory!, { recursive: true });
    if (!files) {
      files = [];
      for (const name of await readdir(directory!)) {
        if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
        const info = await stat(join(directory!, name)).catch(() => null);
        if (info?.isFile()) files.push({ name, bytes: info.size, mtime: info.mtimeMs });
      }
      files.sort((a, b) => a.mtime - b.mtime);
    }
    // Keep the trace identity visible on disk so a session can be found without
    // reverse-engineering a hash. These values have already passed ID validation.
    const sessionIds = [...new Set(body.events
      .map((event: any) => typeof event.api_session_id === 'string' ? event.api_session_id : '')
      .filter(Boolean))];
    const session: string = sessionIds.length === 1 ? String(sessionIds[0]) : sessionIds.length ? 'mixed' : 'pending';
    const trace = filePart(body.trace_id);
    const connection = filePart(body.connection_id);
    const batch = filePart(body.batch_id);
    const name = `${filePart(session)}__${trace}__${connection}__${batch}.json`;
    const traceNeedle = `__${trace}__${connection}__`;
    const existing = files.find(file => file.name === name);
    if (existing) {
      if (await readFile(join(directory!, name), 'utf8') !== encoded) throw new Error('conflict');
      return;
    }
    if (files.filter(file => file.name.includes(traceNeedle)).reduce((a, file) => a + file.bytes, 0) + Buffer.byteLength(encoded) > traceCap) throw new Error('trace-cap');
    let total = files.reduce((a, file) => a + file.bytes, 0);
    const bytes = Buffer.byteLength(encoded);
    while (files.length && (total + bytes > totalCap || files.length >= maxFiles || Date.now() - files[0].mtime > retentionMs)) {
      const oldest = files.shift()!; await unlink(join(directory!, oldest.name)).catch(() => {}); total -= oldest.bytes;
    }
    if (bytes > totalCap) throw new Error('storage-cap');
    await writeFile(join(directory!, name), encoded, { flag: 'wx', mode: 0o600 });
    files.push({ name, bytes, mtime: Date.now() });
  }
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    if (new URL(req.url || '/', 'http://localhost').pathname !== endpoint) return false;
    if (!directory) { json(res, 404, { error: 'disabled' }); req.resume(); return true; }
    if (req.method !== 'POST') { json(res, 405, { error: 'method' }); req.resume(); return true; }
    if (Number(req.headers['content-length'] || 0) > maxBytes) { json(res, 413, { error: 'size' }); req.resume(); return true; }
    if (active >= 32) { json(res, 429, { error: 'busy' }); req.resume(); return true; }
    active++;
    const chunks: Buffer[] = []; let bytes = 0;
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > maxBytes) { json(res, 413, { error: 'size' }); req.resume(); return true; }
        chunks.push(Buffer.from(chunk));
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const allowed = new Set(['schema', 'trace_id', 'connection_id', 'batch_id', 'first_seq', 'last_seq', 'dropped_events', 'events']);
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.has(k)) || body.schema !== 'network-trace-upload.v1'
        || ![body.trace_id, body.connection_id, body.batch_id].every(v => typeof v === 'string' && ID.test(v))
        || ![body.first_seq, body.last_seq, body.dropped_events].every(v => Number.isSafeInteger(v) && v >= 0)
        || !Array.isArray(body.events) || !body.events.length || body.events.length > 128) throw new Error('schema');
      let previous = 0;
      for (const row of body.events) {
        if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(k => !FIELDS.has(k))
          || row.trace_id !== body.trace_id || row.connection_id !== body.connection_id || row.node !== 'browser'
          || row.schema !== 'network-trace.v1' || typeof row.event !== 'string' || !ID.test(row.event)
          || !Number.isSafeInteger(row.event_seq) || row.event_seq <= previous
          || !Number.isSafeInteger(row.mono_ns) || row.mono_ns < 0
          || Object.values(row).some(v => !((typeof v === 'string' && ID.test(v)) || (typeof v === 'number' && Number.isFinite(v) && v >= 0)))) throw new Error('schema');
        previous = row.event_seq;
      }
      if (body.events[0].event_seq !== body.first_seq || previous !== body.last_seq) throw new Error('sequence');
      const encoded = JSON.stringify(body) + '\n';
      const operation = serial.then(() => store(body, encoded)); serial = operation.catch(() => {});
      await operation;
      json(res, 200, { accepted_batch_id: body.batch_id, ack_seq: body.last_seq });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      json(res, code === 'conflict' ? 409 : code.endsWith('-cap') ? 507 : ['schema', 'sequence'].includes(code) || error instanceof SyntaxError ? 400 : 503, { error: ['conflict', 'trace-cap', 'storage-cap', 'schema', 'sequence'].includes(code) ? code : 'unavailable' });
    } finally { active--; }
    return true;
  };
}
