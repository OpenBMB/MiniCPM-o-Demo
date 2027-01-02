import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { WebSocket, WebSocketServer } from 'ws';
import { execute } from './tools.mjs';

const env = {
  ...parseEnv(
    await readFile('.env', 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return '';
      throw e;
    }),
  ),
  ...process.env,
};

// Only the server operator can choose upstreams. Never accept URLs from browser requests.
function endpoint(name, secure) {
  if (!env[name]) return;
  const url = URL.canParse(env[name]) ? new URL(env[name]) : undefined;
  const local = url && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    !url ||
    url.username ||
    url.password ||
    url.hash ||
    !(url.protocol === secure || (local && url.protocol === secure.replace('s:', ':')))
  )
    throw Error('Invalid ' + name + '. Use ' + secure + ' or a loopback endpoint.');
  return url;
}
const target = endpoint('REALTIME_URL', 'wss:');
const model = target?.searchParams.get('model') || env.REALTIME_MODEL || 'MiniCPM-o-5.5';
const config = {
  model,
  ready: !!(target && env.API_KEY),
  maps: !!(endpoint('AMAP_BASE_URL', 'https:') && env.AMAP_API_KEY),
  weather: !!(endpoint('WEATHERAPI_BASE_URL', 'https:') && env.WEATHERAPI_KEY),
  iqs: !!(endpoint('IQS_SEARCH_URL', 'https:') && env.IQS_API_KEY),
  tavily: !!(endpoint('TAVILY_SEARCH_URL', 'https:') && env.TAVILY_API_KEY),
};
const address = '127.0.0.1';
const port = Number(env.PORT || 18805);
const host = address + ':' + port;
const origin = 'http://' + host;
const types = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  wav: 'audio/wav',
};

const server = createServer(async (req, res) => {
  const end = (code) => res.writeHead(code).end();
  const json = (value) =>
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
    return end(403);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  try {
    if (req.url === '/config' && req.method === 'GET') return json(config);
    if (req.url === '/tool' && req.method === 'POST') {
      if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
        return end(403);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      let data = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 16384) return end(413);
      }
      return json(await execute(env, JSON.parse(data), abort.signal));
    }
    if (req.method !== 'GET') return end(405);

    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' ws://" +
        host +
        "; img-src 'self' blob: data:; media-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
    const file = req.url === '/' ? '/index.html' : req.url;
    const match = /^\/(?:assets\/|weather\/)?[\w-]+\.(html|css|js|png|jpg|svg|webp|wav)$/.exec(file);
    if (!match) return end(404);
    const data = await readFile('dist' + file);
    res.writeHead(200, { 'Content-Type': types[match[1]] }).end(data);
  } catch (e) {
    end(e.code === 'ENOENT' ? 404 : 400);
  }
});
const relay = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const match = /^\/realtime\?mode=(audio|omni)$/.exec(req.url);
  if (!match || !config.ready || req.headers.host !== host || req.headers.origin !== origin)
    return socket.destroy();
  const url = new URL(target);
  url.searchParams.set('model', model);
  url.searchParams.set('mode', match[1]);
  relay.handleUpgrade(req, socket, head, (client) => {
    const upstream = new WebSocket(url, {
      headers: { Authorization: 'Bearer ' + env.API_KEY },
      handshakeTimeout: 20000,
      perMessageDeflate: false,
    });
    let init;
    client.on('message', (data, binary) => {
      if (binary || upstream.bufferedAmount > 4194304) return client.close(1008);
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: false });
      else if (!init) init = data;
      else client.close(1008);
    });
    upstream.on('open', () => {
      if (init) upstream.send(init, { binary: false });
      init = undefined;
    });
    upstream.on('message', (data) => {
      if (client.readyState === WebSocket.OPEN) client.send(data, { binary: false });
    });
    upstream.on('unexpected-response', (_, res) => {
      res.destroy();
      client.close(1011, 'HTTP ' + res.statusCode);
      upstream.terminate();
    });
    upstream.on('error', () => client.close(1011));
    upstream.on('close', () => client.close());
    client.on('close', () => upstream.close());
    client.on('error', () => client.terminate());
  });
});
if (process.argv.includes('--watch')) {
  const { build } = await import('vite');
  const watcher = await build({ build: { watch: {} } });
  await new Promise((resolve, reject) =>
    watcher.on('event', (event) => {
      if (event.code === 'ERROR') reject(event.error);
      if (event.code === 'END') resolve();
    }),
  );
}
server.listen(port, address, () =>
  console.log(origin, config.ready ? '' : 'Preview only. Set REALTIME_URL and API_KEY in .env.'),
);
