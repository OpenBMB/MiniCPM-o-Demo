import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const origin = process.env.NETWORK_PROBE_TEST_ORIGIN || 'http://127.0.0.1:9612';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const sockets = [];
  const pings = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.routeWebSocket(/\/speed-probe(?:\\?|$)/, (socket) => {
    const url = new URL(socket.url());
    sockets.push(url);
    socket.onMessage((data) => {
      const message = JSON.parse(String(data));
      if (message.type !== 'ping') return;
      pings.push(message);
      setTimeout(
        () =>
          socket.send(JSON.stringify({ type: 'pong', seq: message.seq, server_at: Date.now() })),
        25,
      );
    });
  });

  await page.goto(origin);
  const trigger = page.locator('.network-status-trigger');
  await trigger.waitFor();
  await page.waitForFunction(
    () => document.querySelector('.network-status')?.classList.contains('good'),
    null,
    { timeout: 13_000 },
  );

  assert.equal(sockets.length, 1, 'one probe WebSocket per page');
  const storedClientId = await page.evaluate(() => localStorage.getItem('minicpmo_client_id'));
  assert.ok(storedClientId?.startsWith('c_'), 'browser client_id is initialized');
  assert.equal(sockets[0].searchParams.get('client_id'), storedClientId);
  assert.ok(sockets[0].searchParams.get('page_session_id')?.startsWith('p_'));
  assert.equal(sockets[0].searchParams.get('client_surface'), 'desktop');
  assert.ok(pings.length >= 3, 'probe sends repeated one-second pings');
  assert.equal(pings[0].client_id, storedClientId);
  assert.equal(pings[0].page_session_id, sockets[0].searchParams.get('page_session_id'));
  assert.ok(pings[1].seq > pings[0].seq);

  await trigger.click();
  const panel = page.getByRole('dialog', { name: '公网连接统计' });
  await panel.waitFor();
  assert.match(await panel.innerText(), /浏览器公网连接/);
  assert.match(await panel.innerText(), /独立探针，不经过推理 API Gateway/);
  assert.match(await panel.innerText(), /当前延迟/);
  assert.match(
    await panel.innerText(),
    new RegExp(storedClientId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  );
  assert.equal(await panel.locator('.network-probe-metrics > div').count(), 6);
  assert.ok((await panel.locator('.network-probe-chart i:not(.empty)').count()) >= 3);
  assert.deepEqual(errors, []);
  console.log(
    `Network probe passed: ${pings.length} pings, stable client identity and healthy statistics.`,
  );
} finally {
  await browser.close();
}
