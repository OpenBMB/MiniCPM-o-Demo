import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicPath } from './public-path.ts';

/** Standalone frontend recordings; confined to this deployment's explicit root. */
export function sessionStorageHandler(env = process.env) {
  const root = env.PLAYGROUND_SESSION_STORAGE_DIR;
  const idPattern = '[A-Za-z0-9_-]{1,128}';
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (!root || !(path === '/api/sessions' || path.startsWith('/api/sessions/') || path.startsWith('/s/'))) return false;
    const json = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (path === '/api/sessions' && req.method === 'GET') {
      const sessions = [];
      for (const name of await readdir(root)) {
        if (!new RegExp(`^${idPattern}$`).test(name)) continue;
        try { sessions.push(JSON.parse(await readFile(join(root, name, 'meta.json'), 'utf8'))); } catch { /* no committed recording */ }
      }
      json(200, { total: sessions.length, sessions }); return true;
    }
    const match = path.match(new RegExp(`^/(api/sessions|s)/(${idPattern})(?:/(comment|upload-recording|recording))?$`));
    if (!match) { json(404, { detail: 'Session route not found' }); return true; }
    const [, kind, id, action] = match; const directory = join(root, id);
    if (req.method === 'POST' && kind === 'api/sessions' && (action === 'comment' || action === 'upload-recording')) {
      const chunks: Buffer[] = []; let total = 0;
      for await (const c of req) { total += c.length; if (total > 64 * 1024 * 1024) { json(413, { detail: 'Recording exceeds 64 MiB' }); return true; } chunks.push(Buffer.from(c)); }
      const body = Buffer.concat(chunks); await mkdir(directory, { recursive: true, mode: 0o700 });
      if (action === 'comment') {
        let value; try { value = JSON.parse(body.toString()); } catch { json(400, { detail: 'Invalid comment' }); return true; }
        if (typeof value.comment !== 'string' || value.comment.length > 2000) { json(400, { detail: 'Invalid comment' }); return true; }
        await writeFile(join(directory, 'comment.txt'), value.comment.trim(), { mode: 0o600 }); json(200, { status: 'ok' }); return true;
      }
      const boundary = String(req.headers['content-type'] || '').match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if (!boundary) { json(400, { detail: 'Multipart recording required' }); return true; }
      const start = body.indexOf('\r\n\r\n'); const end = body.lastIndexOf(Buffer.from(`\r\n--${boundary[1] || boundary[2]}`));
      const header = body.subarray(0, start).toString(); const type = header.match(/Content-Type:\s*([^\r\n]+)/i)?.[1].split(';')[0];
      if (start < 0 || end <= start || !/name="file"/.test(header) || !type || !['audio/wav','audio/x-wav','audio/webm','video/webm','video/mp4','audio/mp4'].includes(type)) { json(400, { detail: 'Unsupported recording upload' }); return true; }
      const data = body.subarray(start + 4, end); await writeFile(join(directory, 'recording'), data, { mode: 0o600 });
      const meta = { session_id: id, content_type: type, size_bytes: data.length, uploaded_at: new Date().toISOString(), source: 'frontend-recording' };
      await writeFile(join(directory, 'meta.json'), JSON.stringify(meta), { mode: 0o600 }); json(200, { status: 'ok', size_bytes: data.length }); return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { json(405, { detail: 'Method not allowed' }); return true; }
    let meta; try { meta = JSON.parse(await readFile(join(directory, 'meta.json'), 'utf8')); } catch { json(404, { detail: 'Session recording not found' }); return true; }
    if (kind === 's') {
      const comment = await readFile(join(directory, 'comment.txt'), 'utf8').catch(() => ''); const escape = (v: string) => v.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
      const recording = publicPath(`/api/sessions/${id}/recording`, env.PLAYGROUND_PUBLIC_BASE_PATH);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; media-src 'self'" }); res.end(`<!doctype html><meta charset="utf-8"><title>会话录制</title><h1>${escape(id)}</h1><p>${escape(comment)}</p><video controls src="${recording}"></video><p><a href="${recording}" download>下载录制</a></p>`); return true;
    }
    if (action === 'recording') { const data = await readFile(join(directory, 'recording')); res.writeHead(200, { 'Content-Type': meta.content_type, 'Content-Length': data.length, 'Cache-Control': 'no-store' }); res.end(req.method === 'HEAD' ? undefined : data); return true; }
    if (action === 'comment') { json(200, { comment: await readFile(join(directory, 'comment.txt'), 'utf8').catch(() => '') }); return true; }
    json(200, meta); return true;
  };
}
