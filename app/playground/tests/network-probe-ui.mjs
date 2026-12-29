import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const origin = process.env.NETWORK_PROBE_TEST_ORIGIN || 'http://127.0.0.1:5198';
const output = process.env.NETWORK_PROBE_SCREENSHOTS;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  await Promise.all(
    [
      { width: 1440, height: 900, path: '/', surface: 'desktop' },
      { width: 320, height: 740, path: '/mobile/', surface: 'mobile' },
    ].map(async ({ width, height, path, surface }) => {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: surface === 'mobile',
      });
      const errors = [],
        urls = [],
        pings = [];
      let reply = true;
      let delay = 0;
      page.on('pageerror', (error) => errors.push(error.message));
      await page.routeWebSocket(/\/speed-probe(?:\?|$)/, (socket) => {
        urls.push(new URL(socket.url()));
        socket.onMessage((raw) => {
          const message = JSON.parse(String(raw));
          pings.push(message);
          if (reply) {
            const response = JSON.stringify({ type: 'pong', seq: message.seq });
            if (delay) setTimeout(() => socket.send(response), delay);
            else socket.send(response);
          }
        });
      });
      await page.goto(`${origin}${path}`);
      const trigger = page.locator('.network-indicator-trigger');
      await trigger.waitFor();
      await page.waitForFunction(
        () => !!document.querySelector('.network-indicator-dot.good'),
        null,
        { timeout: 15_000 },
      );
      assert.equal(urls.length, 1, 'only one active probe per view');
      assert.equal(urls[0].host, new URL(origin).host, 'probe shares the page origin');
      assert.equal(urls[0].searchParams.get('client_surface'), surface);
      assert.equal(
        pings[0].client_id,
        await page.evaluate(() => localStorage.getItem('minicpmo_client_id')),
      );
      assert.equal(await trigger.innerText(), '', 'the indicator has no permanent text');
      await trigger.click();
      const detail = page.locator('.network-indicator-detail');
      await detail.waitFor();
      assert.match(
        await detail.innerText(),
        /1\/1/,
        'first successful heartbeat immediately shows green',
      );
      assert.equal(await detail.getAttribute('role'), 'dialog');
      assert.equal(await detail.locator('.network-probe-metrics > div').count(), 6);
      assert.equal(await detail.locator('.network-probe-chart i').count(), 60);
      assert.match(await detail.innerText(), /延迟 P50/);
      assert.match(await detail.innerText(), /不足 10 次按实际次数/);
      await page.waitForFunction(
        () => document.querySelector('.network-probe-metrics')?.textContent?.includes('10/10'),
        null,
        { timeout: 15_000 },
      );
      const box = await detail.boundingBox();
      assert.ok(
        box.x >= 0 && box.x + box.width <= width,
        `${surface}: popover stays inside the viewport: ${JSON.stringify(box)}`,
      );
      assert.ok(
        box.y >= 0 && box.y + box.height <= height,
        `${surface}: panel stays inside the viewport vertically`,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'no horizontal overflow',
      );
      if (output) {
        await mkdir(output, { recursive: true });
        await page.screenshot({ path: `${output}/minimal-${surface}.png` });
      }
      await page.keyboard.press('Escape');
      assert.equal(await detail.count(), 0);
      await trigger.click();
      await detail.getByRole('button', { name: '关闭' }).click();
      assert.equal(await detail.count(), 0, 'original-style close button dismisses details');
      assert.equal(await trigger.evaluate((el) => document.activeElement === el), true);
      await trigger.click();
      await page.locator('.workspace-content').click({ position: { x: 4, y: 4 } });
      assert.equal(await detail.count(), 0, 'outside click dismisses details');
      reply = false;
      await page.waitForFunction(
        () =>
          document
            .querySelector('.network-indicator-trigger')
            ?.getAttribute('aria-label')
            ?.includes('探针不可达'),
        null,
        { timeout: 6_000 },
      );
      assert.match(await trigger.getAttribute('aria-label'), /尚无当前测量结果/);
      reply = true;
      await page.waitForFunction(
        () => !!document.querySelector('.network-indicator-dot.good'),
        null,
        { timeout: 18_000 },
      );
      delay = 75;
      await page.waitForFunction(
        () => !!document.querySelector('.network-indicator-dot.poor'),
        null,
        { timeout: 5_000 },
      );
      await trigger.click();
      await page.waitForFunction(() => {
        const text = document.querySelector('.network-indicator-detail')?.textContent || '';
        const match = text.match(/RTT：(\d+) ms/);
        return match && Number(match[1]) >= 50;
      });
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        `${surface}: healthy, timeout, recovery, slow RTT, identity, compact layout and popover passed.`,
      );
    }),
  );
  // A blocked handshake has no measurements; it must not masquerade as 0/0 network failure.
  const page = await browser.newPage();
  await page.routeWebSocket(/\/speed-probe(?:\?|$)/, (socket) => socket.close());
  await page.goto(origin);
  const trigger = page.locator('.network-indicator-trigger');
  await page.waitForFunction(() =>
    document
      .querySelector('.network-indicator-trigger')
      ?.getAttribute('aria-label')
      ?.includes('探针不可达'),
  );
  assert.match(await trigger.getAttribute('aria-label'), /尚无当前测量结果/);
  assert.ok(!(await trigger.getAttribute('aria-label')).includes('0/0'));
  assert.equal(await page.locator('.network-indicator-dot.checking').count(), 1);
  await trigger.click();
  assert.match(await page.locator('.network-indicator-detail').innerText(), /证书不受信任/);
  await page.close();
  // On a short landscape screen the original-sized panel scrolls within the viewport.
  const landscape = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
  });
  await landscape.routeWebSocket(/\/speed-probe(?:\?|$)/, (socket) => {
    socket.onMessage((raw) =>
      socket.send(JSON.stringify({ type: 'pong', seq: JSON.parse(String(raw)).seq })),
    );
  });
  await landscape.goto(`${origin}/mobile/`);
  await landscape.locator('.network-indicator-trigger').click();
  const panel = landscape.getByRole('dialog', { name: '公网连接统计' });
  const box = await panel.boundingBox();
  assert.ok(
    box.x >= 0 && box.x + box.width <= 844 && box.y >= 0 && box.y + box.height <= 390,
    'landscape panel fits the screen',
  );
  await landscape.close();
  console.log(
    'Blocked handshake: unavailable probe, unknown quality and no misleading 0/0 passed.',
  );
} finally {
  await browser.close();
}
