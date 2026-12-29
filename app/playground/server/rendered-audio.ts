import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const endpoint = '/api/diagnostics/rendered-audio';
const ID = /^[A-Za-z0-9._:-]{1,160}$/;
const MIME = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/x-wav']);
const safe = (value: string | undefined) => value && ID.test(value) ? value : '';
const extension = (mime: string) => mime === 'audio/mp4' ? 'm4a' : mime === 'audio/wav' || mime === 'audio/x-wav' ? 'wav' : 'webm';

/** Store rendered WebAudio chunks by connection, without requiring a session ID at connect time. */
export function renderedAudioHandler(env = process.env) {
  const configured = env.PLAYGROUND_RENDERED_AUDIO_DIR;
  const traceRoot = env.PLAYGROUND_CLIENT_TRACE_DIR;
  const root = configured || (traceRoot ? join(traceRoot, 'rendered-audio') : '');
  const maxChunkBytes = 2 * 1024 * 1024;
  let serial: Promise<unknown> = Promise.resolve();
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (path !== endpoint) return false;
    if (!root) { json(res, 404, { error: 'disabled' }); req.resume(); return true; }
    if (req.method !== 'POST') { json(res, 405, { error: 'method' }); req.resume(); return true; }
    const traceId = safe(String(req.headers['x-o5-trace-id'] || ''));
    const connectionId = safe(String(req.headers['x-o5-connection-id'] || ''));
    const sessionId = safe(String(req.headers['x-o5-api-session-id'] || ''));
    const seqText = String(req.headers['x-o5-chunk-seq'] || '');
    const seq = Number(seqText);
    const mime = String(req.headers['content-type'] || '').split(';', 1)[0].toLowerCase();
    if (!traceId || !connectionId || !Number.isSafeInteger(seq) || seq < 1 || !MIME.has(mime)) {
      json(res, 400, { error: 'metadata' }); req.resume(); return true;
    }
    if (Number(req.headers['content-length'] || 0) > maxChunkBytes) {
      json(res, 413, { error: 'chunk-too-large' }); req.resume(); return true;
    }
    const chunks: Buffer[] = []; let bytes = 0;
    try {
      for await (const value of req) {
        const chunk = Buffer.from(value); bytes += chunk.length;
        if (bytes > maxChunkBytes) { json(res, 413, { error: 'chunk-too-large' }); return true; }
        chunks.push(chunk);
      }
      if (!bytes) { json(res, 400, { error: 'empty' }); return true; }
      const body = Buffer.concat(chunks);
      const directory = join(root, `${traceId}__${connectionId}`);
      const name = `chunk-${String(seq).padStart(8, '0')}.${extension(mime)}`;
      const manifestPath = join(directory, 'manifest.json');
      const operation = serial.then(async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const target = join(directory, name);
        const existing = await stat(target).catch(() => null);
        if (!existing) await writeFile(target, body, { flag: 'wx', mode: 0o600 });
        else if (existing.size !== body.length) throw new Error('chunk-conflict');
        let manifest: any = { schema: 'rendered-audio.v1', trace_id: traceId, connection_id: connectionId, api_session_id: null, mime_type: mime, chunks: [] };
        try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch { /* first chunk */ }
        manifest.api_session_id = sessionId || manifest.api_session_id || null;
        manifest.mime_type = manifest.mime_type || mime;
        const entry = { seq, file: name, bytes: body.length };
        if (!manifest.chunks.some((item: any) => item.seq === seq)) manifest.chunks.push(entry);
        manifest.chunks.sort((a: any, b: any) => a.seq - b.seq);
        manifest.updated_at = new Date().toISOString();
        await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
      });
      serial = operation.catch(() => {});
      await operation;
      json(res, 200, { accepted_chunk_seq: seq, bytes });
    } catch (error) {
      json(res, error instanceof Error && error.message === 'chunk-conflict' ? 409 : 503, { error: 'unavailable' });
    }
    return true;
  };
}
