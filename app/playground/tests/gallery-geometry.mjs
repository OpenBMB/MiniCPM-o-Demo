import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { galleryDefaults } from './fixtures/gallery-defaults.mjs';

const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const errors = [];
const modes = ['board', 'rejection', 'subagent', 'standalone'];
const guideCopies = new Map();
const sizes = [
  [false, 1920, 1080],
  [false, 1440, 900],
  [false, 1366, 768],
  [false, 1280, 720],
  [false, 1024, 768],
  [false, 900, 700],
  [true, 320, 640],
  [true, 390, 844],
  [true, 430, 932],
  [true, 768, 1024],
  [true, 844, 390],
];
try {
  for (const [mobile, width, height] of sizes) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem(
        'o5-playground-settings-v2',
        JSON.stringify(
          Object.fromEntries(
            [
              'uicard',
              'audio-duplex',
              'video-duplex',
              'board',
              'rejection',
              'subagent',
              'standalone',
            ].map((id) => [id, { apiBase: '/', modelId: 'preview' }]),
          ),
        ),
      );
    });
    await page.route('**/v1/models', (route) =>
      route.fulfill({ json: { data: [{ id: 'preview' }] } }),
    );
    await page.route('**/api/demos/*/defaults', (route) =>
      route.fulfill({
        json: galleryDefaults(),
      }),
    );
    await page.route('**/api/demos/subagent/workspaces/**', (route) =>
      route.fulfill({ json: { path: '', files: [] } }),
    );
    await page.route('**/api/demos/_title', (route) =>
      route.fulfill({ json: { title: 'Geometry check' } }),
    );
    await page.route('**/api/demos/board/tools/display_object_on_board', (route) =>
      route.fulfill({
        json: {
          query: '大象',
          image: {
            image_url:
              'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="lightblue"/></svg>',
          },
          tool_response_content: '{"status":"displayed","name":"大象","reason":"test"}',
        },
      }),
    );
    await page.goto(`${origin}/${mobile ? 'mobile/' : '?layout=desktop'}#gallery`);
    await page.evaluate(async () => {
      const { SessionController } = await import('/shared/session/controller.ts');
      const mount = SessionController.prototype.mountScene;
      SessionController.prototype.mountScene = function (...args) {
        window.geometryController = this;
        return mount.apply(this, args);
      };
    });
    const settle = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    const activate = async (mode) => {
      await page.evaluate((mode) => {
        location.hash = mode;
      }, mode);
      await page.waitForFunction(
        (mode) =>
          window.geometryController?.definition.id === (mode || 'uicard') &&
          window.geometryController.defaults &&
          !window.geometryController.snapshot().configLoading,
        mode,
      );
      await page.evaluate(() => {
        const c = window.geometryController;
        c.dismissError();
        c.dismissSceneNotice();
        c.modelError = '';
        c.update({});
        document.querySelector('.mobile-page-scroll')?.scrollTo(0, 0);
      });
      await settle();
    };
    const measure = () =>
      page.evaluate(() => {
        const box = (selector) => {
          const r = document.querySelector(selector)?.getBoundingClientRect();
          return r
            ? { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }
            : null;
        };
        return {
          focus: box('.stage-focus'),
          side: box('.stage-side'),
          scene: box('.gallery-scene'),
          composer: box('.gallery-composer'),
          dock: box('.stage-dock'),
          status: box('.connection-status'),
          id: box('.session-id'),
          heading: box('.view-heading'),
        };
      });
    for (const lang of ['zh', 'en']) {
      await page.evaluate(async (lang) => {
        const { setLang } = await import('/shared/i18n.ts');
        setLang(lang);
      }, lang);
      await activate('');
      const reference = await measure();
      for (const mode of modes) {
        const label = `${mobile ? 'mobile' : 'desktop'}/${width}x${height}/${lang}/${mode}`;
        await activate(mode);
        await page.locator('.gallery-guide').waitFor();
        await settle();
        const copy = await page.locator('.gallery-guide').evaluate((el) => ({
          heading: el.querySelector('h2').textContent,
          steps: [...el.querySelectorAll('.guide-steps strong')].map((step) => step.textContent),
          label: el.querySelector('.guide-example > span').textContent,
          examples: [...el.querySelectorAll('.guide-example blockquote')].map(
            (example) => example.textContent,
          ),
        }));
        assert.equal(copy.examples.length, 2, `${label}: two examples are always present`);
        assert.equal(
          await page.locator('.gallery-guide h2').isVisible(),
          true,
          `${label}: guide heading is visible`,
        );
        for (const example of await page.locator('.guide-example blockquote').all())
          assert.equal(await example.isVisible(), true);
        const copyKey = `${lang}/${mode}`;
        if (guideCopies.has(copyKey))
          assert.deepEqual(
            copy,
            guideCopies.get(copyKey),
            `${label}: identical copy on desktop and mobile`,
          );
        else guideCopies.set(copyKey, copy);
        const idle = await measure();
        assert.ok(
          Math.abs(idle.focus.height - reference.focus.height) < 1,
          `${label}: display height matches main (${idle.focus.height}/${reference.focus.height})`,
        );
        assert.ok(
          Math.abs(idle.focus.width - reference.focus.width) < 1,
          `${label}: display width matches main`,
        );
        assert.ok(
          Math.abs(idle.side.height - reference.side.height) < 1,
          `${label}: conversation height matches main`,
        );
        const fit = await page.locator('.gallery-guide').evaluate((el) => {
          const guide = el.getBoundingClientRect(),
            parent = el.parentElement.getBoundingClientRect();
          const step = el.querySelector('.guide-steps strong');
          const scale = new DOMMatrixReadOnly(getComputedStyle(el).transform).a;
          return {
            fits:
              guide.top >= parent.top - 1 &&
              guide.bottom <= parent.bottom + 1 &&
              guide.left >= parent.left - 1 &&
              guide.right <= parent.right + 1,
            font: parseFloat(getComputedStyle(step).fontSize) * scale,
            parentHeight: parent.height,
            guideHeight: guide.height,
          };
        });
        assert.equal(fit.fits, true, `${label}: complete guide fits (${JSON.stringify(fit)})`);
        assert.ok(fit.font >= 9.5, `${label}: concise guide stays readable (${fit.font})`);
        if (mobile && mode === 'standalone') {
          assert.ok(
            idle.composer.y >= idle.scene.bottom - 1 && idle.composer.bottom <= idle.focus.bottom,
            `${label}: message area and input share the fixed display`,
          );
          assert.equal(await page.locator('.stage-dock .composer').count(), 0);
          const chips = await page
            .locator('.event-examples button')
            .evaluateAll((buttons) => buttons.map((el) => el.getBoundingClientRect().top));
          assert.ok(
            Math.max(...chips) - Math.min(...chips) < 1,
            `${label}: examples stay on one row`,
          );
        }
        await page.evaluate((mode) => {
          const c = window.geometryController;
          c.fc = { ready: true, sendToolResult() {}, sendStandaloneEvent() {}, close() {} };
          c.update({
            phase: 'listening',
            startedAt: Date.now(),
            sessionId: 'sess_6a871971026d',
            dirty: true,
            error: '',
            sceneNotice: '',
          });
          const fail = (error) => {
            throw error;
          };
          if (mode === 'board')
            c.handleFc(
              {
                type: 'response.tool_call.done',
                unit_index: 1,
                tool_call_id: 'geometry-board',
                call: { name: 'display_object_on_board', arguments: { name: '大象' } },
              },
              fail,
            );
          else if (mode === 'rejection') {
            c.handleFc({ type: 'response.think.begin', unit_index: 1 }, fail);
            c.handleFc(
              { type: 'response.think.end', unit_index: 1, full_text: '我将这个人登记为用户。' },
              fail,
            );
          } else if (mode === 'subagent')
            c.scene.update({
              entries: Array.from({ length: 20 }, (_, i) => ({
                id: `task-${i}`,
                name: 'calculate',
                args: 'x'.repeat(300),
                status: 'done',
                result: '42',
              })),
            });
          else
            for (let i = 0; i < 15; i++) c.scene.onExternalEvent(`event-${i}`, '快递已经送到门口');
        }, mode);
        if (mode === 'board') await page.locator('.card.ready').waitFor();
        if (mode === 'standalone')
          await page.locator('.composer textarea').fill('很长的外部消息。'.repeat(80));
        await settle();
        const active = await measure();
        for (const area of ['focus', 'scene', 'side', 'dock'])
          assert.ok(
            Math.abs(active[area].height - idle[area].height) < 1,
            `${label}: ${area} height stays constant (${active[area].height}/${idle[area].height})`,
          );
        assert.equal(await page.locator('.live-footnote').count(), 0);
        assert.ok(
          Math.abs(
            active.id.y + active.id.height / 2 - (active.status.y + active.status.height / 2),
          ) < 1,
          `${label}: session ID stays on status row`,
        );
        if (mobile)
          assert.ok(
            Math.abs(active.id.right - active.heading.right) < 1,
            `${label}: session ID aligns right`,
          );
        const buttons = page.locator('.stage-dock .dock-tool');
        assert.equal(await buttons.count(), 2, `${label}: pause and microphone match main`);
        await buttons.first().click();
        assert.equal(await page.evaluate(() => window.geometryController.snapshot().paused), true);
        await buttons.first().click();
        await buttons.last().click();
        assert.equal(await page.evaluate(() => window.geometryController.snapshot().muted), true);
        const overflow = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          width: innerWidth,
          content: document.querySelector('.workspace-content').scrollWidth,
          client: document.querySelector('.workspace-content').clientWidth,
        }));
        assert.ok(
          overflow.document <= width + 1 && overflow.content <= overflow.client + 1,
          `${label}: no horizontal overflow`,
        );
        if (
          process.env.GALLERY_TEST_SCREENSHOTS &&
          lang === 'zh' &&
          [320, 390, 1366, 1440].includes(width)
        ) {
          await mkdir(process.env.GALLERY_TEST_SCREENSHOTS, { recursive: true });
          await page.screenshot({
            path: `${process.env.GALLERY_TEST_SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-${width}-${mode}.png`,
          });
        }
        await page.evaluate(() => {
          window.geometryController.fc = null;
          window.geometryController.stop();
        });
      }
    }
    await page.close();
    console.log(
      `Fixed areas checked: ${mobile ? 'mobile' : 'desktop'} ${width}x${height}, four modes, Chinese/English, complete guides, unchanged idle/live geometry, status and controls`,
    );
  }
  assert.deepEqual(errors, [], 'No browser runtime errors');
} finally {
  await browser.close();
}
