import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { galleryDefaults } from './fixtures/gallery-defaults.mjs';

const origin = process.env.SELECTED_FEATURES_ORIGIN || 'http://127.0.0.1:19612';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: mobile ? 390 : 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/demos/*/defaults', (r) => r.fulfill({ json: galleryDefaults() }));
    await page.route('**/api/settings-presets', (r) => r.fulfill({
      json: {
        defaultPreset: 'integration',
        applyDefaultPresetOnce: false,
        presets: [{ id: 'integration', label: 'Integration', settings: {} }],
      },
    }));
    await page.route('**/api/demos/_title', (r) => r.fulfill({ json: { title: 'Test' } }));
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    await page.route('**/api/experience-bootstrap', async (r) => {
      await gate;
      await r.fulfill({
        json: {
          apiBase: 'https://api.example.test',
          apiKey: 'test-demo-key',
        },
      });
    });
    await page.routeWebSocket(/\/speed-probe/, (ws) => {
      ws.onMessage((raw) => ws.send(JSON.stringify({ type: 'pong', seq: JSON.parse(String(raw)).seq })));
    });
    await page.goto(origin + (mobile ? '/mobile/' : '/'), { waitUntil: 'domcontentloaded' });
    await page.getByRole('status').filter({ hasText: '正在准备体验' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '高级选项', exact: true }).count(), 0);
    release();
    const advanced = page.getByRole('button', { name: '高级选项', exact: true });
    await advanced.waitFor();
    await advanced.click();
    const panel = page.getByRole('complementary', { name: '高级选项', exact: true });
    assert.equal(await panel.getByText('配置预设', { exact: true }).count(), 1);
    assert.equal(await panel.getByRole('button', { name: '覆盖当前设置' }).count(), 0);
    assert.equal(await panel.getByRole('switch', { name: '录制实际 WebAudio 输出' }).count(), 0);
    await panel.getByRole('combobox', { name: '输入来源', exact: true }).waitFor();
    assert.equal(await panel.getByLabel('API 地址', { exact: true }).inputValue(), 'https://api.example.test');
    assert.equal(await panel.getByLabel('模型 ID', { exact: true }).count(), 0);
    assert.equal(await panel.getByLabel('API Key', { exact: true }).inputValue(), 'test-demo-key');
    await panel.getByLabel('API Key', { exact: true }).fill('another-test-key');
    await panel.getByRole('button', { name: '确认', exact: true }).click();
    await panel.getByRole('button', { name: '收起高级选项' }).click();
    await advanced.click();
    assert.equal(await panel.getByLabel('API Key', { exact: true }).inputValue(), 'another-test-key');
    await panel.getByRole('combobox', { name: '输入来源', exact: true }).selectOption('file', { timeout: 5000 }).catch(async (error) => {
      console.log(await panel.innerText());
      throw error;
    });
    assert.ok(await panel.locator('input[type=file]').first().isVisible());
    assert.ok(await panel.getByLabel('测速探针地址', { exact: true }).isVisible());
    await panel.getByRole('button', { name: '收起高级选项' }).click();
    await page.locator('.network-status-trigger').click();
    await page.getByRole('dialog', { name: '公网连接统计' }).waitFor();
    await page.screenshot({ path: `/tmp/mr2-selected-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
    const behavior = await page.evaluate(async () => {
      const { defaultsFor, defaultContextModes } = await import('/shared/session/options.ts');
      const { SessionController } = await import('/shared/session/controller.ts');
      const { cases } = await import('/app/registry.ts');
      const settings = defaultsFor('audio-duplex');
      const contexts = defaultContextModes();
      const definition = cases.find((c) => c.protocol === 'fc') || cases[0];
      const controller = new SessionController(definition);
      let stopped = false;
      let closed = false;
      controller.player = { stop() { stopped = true; }, ctx: { close() { closed = true; return Promise.resolve(); } } };
      controller.activeTrace = { markIncomplete() {}, record() {}, finalize() { return Promise.resolve(); } };
      const result = controller.stop();
      const resultIsPromise = typeof result?.then === 'function';
      await result;
      controller.dispose();
      return {
        sliding: settings.slidingWindowMode,
        contexts,
        maxSliceNums: settings.maxSliceNums,
        resultIsPromise,
        stopped,
        closed,
      };
    });
    assert.equal(behavior.sliding, 'basic');
    assert.equal(behavior.contexts.tools.send, false);
    assert.equal(behavior.contexts.plain.send, true);
    assert.equal(behavior.maxSliceNums, 2);
    assert.equal(behavior.resultIsPromise, true);
    assert.equal(behavior.stopped, true);
    assert.equal(behavior.closed, true);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('Desktop/mobile: bootstrap wait+prefill, advanced input, JSON presets, defaults and asynchronous stop passed.');
} finally {
  await browser.close();
}
