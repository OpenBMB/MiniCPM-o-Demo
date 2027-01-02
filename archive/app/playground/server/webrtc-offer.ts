import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_OFFER_BYTES = 128 * 1024;

export function webrtcOfferHandler(env: Record<string, string | undefined> = process.env) {
  const target = env.PLAYGROUND_WEBRTC_OFFER_URL;
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    if (new URL(req.url || '/', 'http://localhost').pathname !== '/api/webrtc/offer') return false;
    const reply = (status: number, body: string) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(body);
    };
    const fail = (status: number, detail: string) => reply(status, JSON.stringify({ detail }));
    if (!target) {
      fail(503, 'WebRTC overlay endpoint is not configured');
      return true;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      fail(405, 'Method not allowed');
      return true;
    }
    // Browser requests must come from the app page.
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
      fail(403, 'Offer must be same-origin');
      return true;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_OFFER_BYTES) {
          req.resume();
          fail(413, 'SDP offer is too large');
          return true;
        }
        chunks.push(chunk);
      }
      const response = await fetch(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.PLAYGROUND_WEBRTC_SIGNAL_TOKEN
            ? { Authorization: `Bearer ${env.PLAYGROUND_WEBRTC_SIGNAL_TOKEN}` }
            : {}),
        },
        body: Buffer.concat(chunks),
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      });
      reply(response.status, response.ok ? await response.text() : JSON.stringify({
        detail: response.status === 503 ? 'WebRTC overlay is at capacity' : 'WebRTC offer failed',
      }));
    } catch {
      if (!res.destroyed) fail(502, 'WebRTC overlay is unavailable');
    } finally {
      res.off('close', abort);
    }
    return true;
  };
}
