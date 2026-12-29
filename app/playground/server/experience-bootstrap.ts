import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';

/** Explicitly public demo credential, provisioned outside source/build artifacts. */
export function experienceBootstrapHandler(env = process.env) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    if (new URL(req.url || '/', 'http://localhost').pathname !== '/api/experience-bootstrap') return false;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') { res.writeHead(405); res.end('{}'); return true; }
    const file = env.PLAYGROUND_EXPERIENCE_BOOTSTRAP_FILE;
    if (!file) { res.writeHead(404); res.end('{}'); return true; }
    try {
      const info = await stat(file);
      if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 8192) throw new Error('configuration');
      const value = JSON.parse(await readFile(file, 'utf8'));
      const url = new URL(value.apiBase);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
        || typeof value.apiKey !== 'string' || !value.apiKey.trim() || value.apiKey.length > 4096) throw new Error('configuration');
      res.writeHead(200);
      res.end(JSON.stringify({ apiBase: url.toString().replace(/\/$/, ''), apiKey: value.apiKey.trim() }));
    } catch {
      res.writeHead(503); res.end('{"error":"Experience configuration unavailable"}');
    }
    return true;
  };
}
