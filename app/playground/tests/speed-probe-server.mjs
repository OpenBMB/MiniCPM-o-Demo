import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import {
  attachSpeedProbeServer,
  handleSpeedProbeHttp,
  SPEED_PROBE_HEALTH_PATH,
  SPEED_PROBE_PATH,
} from '../server/speed-probe.ts';

const server = createServer((request, response) => {
  if (handleSpeedProbeHttp(request, response)) return;
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ status: 'ok' }));
});
const probe = attachSpeedProbeServer(server, { closeUnknownUpgrades: true });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');

const health = await fetch(`http://127.0.0.1:${address.port}${SPEED_PROBE_HEALTH_PATH}`);
assert.equal(health.status, 200);
assert.deepEqual(await health.json(), {
  status: 'ok',
  service: 'speed-probe',
  protocol: 'speed-probe.v1',
});

const socket = new WebSocket(`ws://127.0.0.1:${address.port}${SPEED_PROBE_PATH}`);
const messages = [];
const waiters = [];
socket.on('message', (data) => {
  const message = JSON.parse(data.toString());
  const waiter = waiters.shift();
  if (waiter) waiter.resolve(message);
  else messages.push(message);
});
const nextMessage = () =>
  messages.length
    ? Promise.resolve(messages.shift())
    : new Promise((resolve, reject) => waiters.push({ resolve, reject }));

try {
  await once(socket, 'open');
  const ready = await nextMessage();
  assert.equal(ready.type, 'probe.ready');
  assert.equal(ready.protocol, 'speed-probe.v1');

  socket.send(
    JSON.stringify({
      type: 'ping',
      seq: 17,
      sent_at: Date.now(),
      client_id: 'c_probe_test',
      page_session_id: 'p_probe_test',
    }),
  );
  const pong = await nextMessage();
  assert.equal(pong.type, 'pong');
  assert.equal(pong.seq, 17);
  assert.equal(typeof pong.server_at, 'number');
  console.log('Application-server probe passed: ready and ping/pong.');
} finally {
  socket.close();
  await once(socket, 'close');
  probe.close();
  server.close();
}
