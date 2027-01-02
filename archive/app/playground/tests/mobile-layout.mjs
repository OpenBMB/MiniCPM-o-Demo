import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const origin = process.env.MOBILE_TEST_ORIGIN || 'http://127.0.0.1:9567';
const output = process.env.MOBILE_TEST_SCREENSHOTS;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
let checks = 0;
async function layout(page, label) {
  const data = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const root = document.querySelector('.mobile-playground');
    const scroll = document.querySelector('.workspace-content, .gallery-content');
    const overflow = [...document.querySelectorAll('button, input, textarea, select, .mobile-app-header')].filter(el => {
      const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
      if (rect.width <= 1 || rect.height <= 1 || css.visibility === 'hidden' || css.opacity === '0') return false;
      // Elements inside the closed native navigation dialog have no rect.
      return rect.left < -2 || rect.right > width + 2;
    }).map(el => ({ tag: el.tagName, cls: el.className, label: el.getAttribute('aria-label') || el.textContent.slice(0, 35) }));
    return { width, doc: document.documentElement.scrollWidth, scroll: scroll?.scrollWidth, rootHeight: root?.getBoundingClientRect().height, viewportHeight: visualViewport.height, overflow };
  });
  assert.ok(data.doc <= data.width + 2, `${label}: document overflow ${JSON.stringify(data)}`);
  assert.ok(!data.scroll || data.scroll <= data.width + 2, `${label}: content overflow ${JSON.stringify(data)}`);
  assert.deepEqual(data.overflow, [], `${label}: horizontal control overflow`);
  if (data.rootHeight) assert.ok(data.rootHeight <= data.viewportHeight + 1, `${label}: viewport height`);
  checks++;
}
async function shot(page, name) {
  if (output) { await mkdir(output, { recursive: true }); await page.screenshot({ path: `${output}/${name}.png` }); }
}
async function mockModels(page) {
  await page.route('**/v1/info', route => route.fulfill({ json: { models: [{ model: { name: 'test', input_modes: ['audio', 'omni'] } }], realtime_paths: { audio: '/v1/realtime?mode=audio', omni: '/v1/realtime?mode=omni' } } }));
  await page.route('**/v1/models', route => route.fulfill({ json: { object: 'list', data: [{ id: 'test', capabilities: { modes: ['audio', 'omni'] } }] } }));
}
async function checkNavigationGestures(page) {
  const scroll = page.locator('.mobile-page-scroll');
  await scroll.evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }));
  const geometry = () => page.evaluate(() => ({
    y: [...document.querySelectorAll('.mobile-app-header, .workspace-header, .workspace-content, .gallery-content')].map(el => el.getBoundingClientRect().y),
    offset: document.querySelector('.mobile-page-scroll').scrollTop,
    dock: document.querySelector('.stage-dock, .interaction-dock')?.getBoundingClientRect().y,
  }));
  const before = await geometry();
  const height = await page.locator('.mobile-app-header, .workspace-header').evaluateAll(items => items.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0));
  const client = await page.context().newCDPSession(page);
  const x = 180, y = height + 100;
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 6; i++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 10 }] });
    await page.waitForTimeout(30);
  }
  const during = await geometry();
  assert.ok(during.offset > 5 && during.offset < height, `Native partial scroll: ${JSON.stringify(during)}`);
  for (let i = 0; i < before.y.length; i++) {
    assert.ok(Math.abs((before.y[i] - during.y[i]) - during.offset) < 1, 'Both headers and content move by exactly the same native scroll offset');
  }
  if (before.dock !== undefined) assert.equal(during.dock, before.dock, 'Dock stays fixed while the page scrolls');
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  // Native proximity snapping settles with all content below the navigation.
  await scroll.evaluate((el, top) => el.scrollTo({ top: top - 12, behavior: 'smooth' }), height);
  await page.waitForFunction(top => Math.abs(document.querySelector('.mobile-page-scroll').scrollTop - top) < 1, height);
  const snapped = await geometry();
  assert.ok(Math.abs(snapped.y.at(-1)) < 1, 'Content starts at the viewport top after snapping');
  assert.equal(await page.locator('.mobile-app-header, .workspace-header').evaluateAll(items => items.every(el => el.getBoundingClientRect().bottom <= 1)), true);
  const status = page.locator('.view-heading');
  if (await status.count()) assert.ok((await status.boundingBox()).y >= 0, 'Ready/session status is visible below the hidden navigation');
  await scroll.evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => document.querySelector('.mobile-page-scroll').scrollTop < 1);
  await client.detach();
}

try {
  for (const size of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 430, height: 932 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.stack));
    await mockModels(page);
    await page.goto(`${origin}/mobile/`);
    await page.locator('.mobile-playground').waitFor();
    assert.equal(await page.locator('meta[name="application-layout"]').getAttribute('content'), 'o5-mobile-v2');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.workspace-actions .developer-toggle .design-icon').isVisible(), true);
    await layout(page, `${size.width}/main`);
    if (size.width === 390) await shot(page, 'main');
    assert.equal(await page.locator('.mobile-view-tabs').count(), 0);
    assert.equal(await page.locator('.stage-focus').isVisible(), true);
    assert.equal(await page.locator('.stage-side .transcript').isVisible(), true);
    assert.equal(await page.locator('.stage-dock .start-button').isVisible(), true);
    assert.equal(await page.locator('.dock-group.right button').count(), 0, 'Session controls are absent before starting');
    const row = await page.locator('.main-live-controls').evaluate(el => {
      const left = el.querySelector('.dock-group.left').getBoundingClientRect(), start = el.querySelector('.start-button').getBoundingClientRect(), right = el.querySelector('.dock-group.right').getBoundingClientRect();
      return { y: [left.y + left.height / 2, start.y + start.height / 2, right.y + right.height / 2], buttonWidth: start.width, center: start.x + start.width / 2, viewport: innerWidth, clear: left.right <= start.left && right.left >= start.right };
    });
    assert.ok(Math.max(...row.y) - Math.min(...row.y) < 3, 'Controls occupy one row');
    assert.ok(row.buttonWidth <= 104, 'Start button is shorter');
    const dock = await page.locator('.stage-dock').boundingBox();
    assert.ok(dock.height <= 47, 'Dock and buttons use the reduced mobile height');
    assert.equal((await page.locator('.start-button').boundingBox()).height, 30);
    assert.ok(Math.abs(row.center - row.viewport / 2) < 1, 'Start button stays at screen center');
    assert.ok(row.clear, 'Side controls do not overlap the centered button');
    if (size.width === 390) await checkNavigationGestures(page);
    await page.getByRole('button', { name: '展开导航', exact: true }).click();
    assert.equal(await page.locator('.mobile-navigation').evaluate(el => el.open), true);
    assert.equal(await page.locator('.mobile-navigation .sidebar').isVisible(), true);
    await layout(page, `${size.width}/navigation`);
    await page.locator('.mobile-navigation > header button').click();
    await page.getByRole('button', { name: '高级选项', exact: true }).click();
    const settings = page.locator('.developer-panel');
    await settings.waitFor();
    await settings.locator('details').evaluateAll(items => items.forEach(el => el.open = true));
    await layout(page, `${size.width}/settings`);
    await page.getByRole('spinbutton', { name: 'Max KV Tokens', exact: true }).fill('32000');
    await settings.getByRole('button', { name: '确认', exact: true }).click();
    assert.equal(await page.getByRole('spinbutton', { name: 'Max KV Tokens', exact: true }).inputValue(), '32000');
    if (size.width === 390) await shot(page, 'settings');
    await page.getByRole('button', { name: '收起高级选项', exact: true }).click();
    for (const hash of ['gallery', 'board', 'rejection', 'subagent', 'standalone']) {
      await page.goto(`${origin}/mobile/#${hash}`);
      await page.locator('.mobile-playground').waitFor();
      await page.waitForTimeout(300);
      await layout(page, `${size.width}/${hash}`);
      if (size.width === 390 && hash === 'gallery') await checkNavigationGestures(page);
      if (size.width === 390) await shot(page, hash);
    }
    await context.close();
    console.log(`Mobile checked: ${size.width} × ${size.height}`);
  }
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  await mockModels(page);
  await page.goto(origin);
  assert.equal(await page.locator('.mobile-playground, .mobile-entry-notice').count(), 0);
  assert.equal(await page.locator('.playground-app > .sidebar').isVisible(), true);
  assert.equal(await page.locator('.main-stage').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2);
  assert.equal(await page.locator('link[href*="mobile/styles.css"]').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('.mobile-playground, .mobile-entry-notice').count(), 0);
  await desktop.close();
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await phone.newPage(); await mockModels(p); await p.goto(origin);
  await p.locator('.mobile-playground').waitFor();
  assert.equal(new URL(p.url()).pathname, '/mobile/');
  await p.goto(`${origin}/?layout=desktop#gallery`);
  await p.locator('.playground-app > .sidebar').waitFor();
  assert.equal(await p.locator('.mobile-playground').count(), 0);
  await p.goto(`${origin}/?test=redirect#board`);
  await p.locator('.mobile-playground').waitFor();
  assert.equal(new URL(p.url()).pathname, '/mobile/');
  assert.equal(new URL(p.url()).search, '?test=redirect');
  assert.equal(new URL(p.url()).hash, '#board');
  await phone.close();
  assert.deepEqual(errors, [], 'Mobile runtime errors');
  console.log(`Passed ${checks} mobile layout checks, settings persistence, all Gallery scenes, single-row controls, automatic mobile entry and desktop isolation.`);
} finally { await browser.close(); }
