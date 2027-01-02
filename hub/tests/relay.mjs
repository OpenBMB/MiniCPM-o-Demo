// Offline relay integration with a short-lived localhost certificate. No external services.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { WebSocketServer, WebSocket } from 'ws';
const dir = mkdtempSync(join(tmpdir(), 'duflex-relay-'));
const cert = join(dir, 'cert.pem'),
  key = join(dir, 'key.pem');
let server, proxy, socket;
try {
  writeFileSync(
    join(dir, 'openssl.cnf'),
    '[req]\ndistinguished_name=dn\nx509_extensions=local\n[dn]\n[local]\nsubjectAltName=IP:127.0.0.1\n',
  );
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-keyout',
      key,
      '-out',
      cert,
      '-config',
      join(dir, 'openssl.cnf'),
    ],
    { stdio: 'pipe' },
  );
  server = createServer({ key: readFileSync(key), cert: readFileSync(cert) });
  const upstream = new WebSocketServer({ server });
  upstream.on('connection', (ws, req) => {
    assert.equal(req.headers.authorization, 'Bearer test-fixture');
    assert.equal(req.url, '/custom/duplex?region=test&model=local-omni&mode=omni');
    ws.on('message', (raw) => ws.send(raw.toString()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = process.env.TEST_PORT || '19853',
    origin = 'http://127.0.0.1:' + port;
  proxy = spawn(process.execPath, ['server/index.mjs'], {
    env: {
      ...process.env,
      PORT: port,
      API_KEY: 'test-fixture',
      AMAP_API_KEY: '',
      WEATHERAPI_KEY: '',
      IQS_API_KEY: '',
      TAVILY_API_KEY: '',
      REALTIME_URL: 'wss://127.0.0.1:' + server.address().port + '/custom/duplex?region=test',
      REALTIME_MODEL: 'local-omni',
      NODE_EXTRA_CA_CERTS: cert,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const signal = AbortSignal.timeout(7000);
  await once(proxy.stdout, 'data', { signal });
  assert.deepEqual(await (await fetch(origin + '/config')).json(), {
    model: 'local-omni',
    ready: true,
    maps: false,
    weather: false,
    iqs: false,
    tavily: false,
  });
  assert.equal((await fetch(origin + '/.env')).status, 404);
  assert.equal(
    (await fetch(origin + '/tool', { method: 'POST', headers: { Origin: 'https://example.org' } }))
      .status,
    403,
  );
  for (const voice of ['zh', 'en']) {
    socket = new WebSocket(origin.replace('http', 'ws') + '/realtime?mode=omni', { origin });
    await once(socket, 'open', { signal });
    for (const payload of [
      { type: 'session.init', payload: { voice, protocol_version: '5', fc_duplex: true } },
      { type: 'input.tool_result', tool_call_id: 'c1', content: 'ok' },
    ]) {
      socket.send(JSON.stringify(payload));
      const [echo] = await once(socket, 'message', { signal });
      assert.deepEqual(JSON.parse(echo.toString()), payload);
    }
    socket.close();
    await once(socket, 'close', { signal });
  }
  console.log('Local WSS relay, voice forwarding, server-side authorization and origin checks passed');
} finally {
  socket?.terminate();
  proxy?.kill();
  server?.close();
  rmSync(dir, { recursive: true, force: true });
}
