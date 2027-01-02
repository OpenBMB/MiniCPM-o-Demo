import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { galleryDefaults } from './fixtures/gallery-defaults.mjs';

const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const errors = [];
const labels = {
  board: '灵感画板',
  rejection: '说话人识别',
  subagent: 'SubAgent',
  standalone: '外部事件',
};
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: mobile ? 390 : 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    page.on('pageerror', (error) => errors.push(error.message));
    let searches = 0,
      workspaces = 0;
    const requests = [];
    const pending = new Map();
    const counts = new Map();
    await page.route('**/v1/models', (route) =>
      route.fulfill({ json: { data: [{ id: 'preview' }] } }),
    );
    await page.route('**/api/demos/*/defaults', (route) =>
      route.fulfill({
        json: galleryDefaults(),
      }),
    );
    await page.route('**/api/demos/subagent/workspaces/**', (route) => {
      workspaces++;
      return route.fulfill({ json: { path: '/preview/workspace', files: [] } });
    });
    await page.route('**/api/demos/board/tools/display_object_on_board', (route) => {
      searches++;
      const { name } = route.request().postDataJSON();
      return route.fulfill({
        json: {
          query: name,
          image: {
            image_url:
              'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="lightblue"/></svg>',
          },
          tool_response_content: JSON.stringify({ status: 'displayed', name, reason: 'test' }),
        },
      });
    });
    await page.route('**/api/demos/_title', async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      const key =
        Object.values(labels).find((label) => body.transcript.startsWith(`体验：${label}`)) ||
        '主入口';
      counts.set(key, (counts.get(key) || 0) + 1);
      if (counts.get(key) === 1) {
        pending.set(key, route);
        return;
      }
      await route.fulfill({ json: { title: `${key}最终标题` } });
      const previous = pending.get(key);
      pending.delete(key);
      await previous?.fulfill({ json: { title: '迟到的临时标题' } });
    });
    await page.goto(`${origin}/${mobile ? 'mobile/' : '?layout=desktop'}#gallery`);
    await page.evaluate(async () => {
      const { SessionController } = await import('/shared/session/controller.ts');
      const mount = SessionController.prototype.mountScene;
      SessionController.prototype.mountScene = function (...args) {
        window.currentController = this;
        return mount.apply(this, args);
      };
    });
    const nav = async () => {
      if (mobile && !(await page.locator('.mobile-navigation').evaluate((el) => el.open)))
        await page.getByRole('button', { name: '展开导航', exact: true }).click();
    };
    const activate = async (mode) => {
      await page.evaluate((mode) => {
        location.hash = mode;
      }, mode);
      await page
        .locator(
          `.gallery-stage-${mode} .scene-mount > .stage, .main-workspace .scene-mount > .stage`,
        )
        .waitFor({ state: 'attached' });
      await page.waitForFunction(
        (mode) =>
          window.currentController?.definition.id === (mode || 'uicard') &&
          window.currentController.defaults &&
          !window.currentController.snapshot().configLoading,
        mode,
      );
    };
    const begin = async () =>
      page.evaluate(() => {
        const c = window.currentController;
        c.fc = { ready: true, sendToolResult() {}, sendStandaloneEvent() {}, close() {} };
        c.update({ phase: 'listening', startedAt: Date.now(), error: '', dirty: true });
      });
    const finish = async () => page.evaluate(() => window.currentController.stop());
    const waitTitle = async (title) => {
      await nav();
      await page.locator('.session-name').filter({ hasText: title }).waitFor();
      assert.equal(await page.locator('.session-item').count(), 1);
    };
    await activate('');
    await begin();
    await page.evaluate(() =>
      window.currentController.update({
        timeline: [
          {
            id: 'main',
            kind: 'speech',
            text: '主入口的测试对话，用来验证原有历史列表始终与各个 Gallery 模式的记录保持隔离，主入口标题照常生成。',
            open: false,
          },
        ],
      }),
    );
    await page.waitForFunction(() => document.querySelectorAll('.session-item').length === 1);
    await finish();
    await waitTitle('主入口最终标题');
    if (mobile) await page.locator('.mobile-navigation > header button').click();
    for (const mode of Object.keys(labels)) {
      await activate(mode);
      assert.equal(
        await page.locator('.session-item').count(),
        0,
        `${mode} starts with its own empty history`,
      );
      await begin();
      await page.evaluate((mode) => {
        const c = window.currentController;
        const fail = (error) => {
          throw error;
        };
        if (mode === 'board') {
          for (let i = 0; i < 13; i++)
            c.handleFc(
              {
                type: 'response.tool_call.done',
                unit_index: i,
                tool_call_id: `board-${i}`,
                call: { name: 'display_object_on_board', arguments: { name: `Animal ${i}` } },
              },
              fail,
            );
        } else if (mode === 'rejection') {
          for (const [index, text] of [
            '这是用户第一次对我说话，我将这个人登记为用户，此后只回复用户。',
            '这不是用户，是新的说话人 1，不回应。',
          ].entries()) {
            c.handleFc({ type: 'response.think.begin', unit_index: index }, fail);
            c.handleFc(
              { type: 'response.think.delta', unit_index: index, steps: [{ kind: 'text', text }] },
              fail,
            );
            c.handleFc({ type: 'response.think.end', unit_index: index, full_text: text }, fail);
          }
        } else if (mode === 'subagent') {
          c.scene.update({
            entries: [
              {
                id: 'task-1',
                name: 'calculate',
                args: '{"expression":"6*7"}',
                status: 'done',
                result: '42',
                unit: 3,
              },
            ],
            files: [{ name: 'result.txt', size: 2 }],
          });
          c.update({
            timeline: [
              {
                id: 'task-tool',
                kind: 'tool',
                callId: 'task-1',
                name: 'calculate',
                args: { expression: '6*7' },
                status: 'done',
              },
            ],
          });
        } else {
          c.scene.onExternalEvent('event-1', '快递已经送到门口');
          c.scene.onUnitStarted({ unit_index: 4, standalone_events: [{ event_id: 'event-1' }] });
          c.update({
            units: [
              {
                index: 4,
                inputs: [{ kind: 'event', id: 'event-1', text: '快递已经送到门口' }],
                spoken: '',
                actions: [],
                committed: true,
              },
            ],
          });
        }
      }, mode);
      if (mode === 'board')
        await page.locator('.card.ready').nth(12).waitFor({ state: 'attached' });
      if (mode === 'rejection') await page.locator('.speaker-card').nth(1).waitFor();
      await finish();
      await waitTitle(`${labels[mode]}最终标题`);
      if (mobile) await page.locator('.mobile-navigation > header button').click();
      await page.evaluate(() => {
        window.previousController = window.currentController;
      });
      await nav();
      await page.locator('.new-session').click();
      await page.waitForFunction(() => window.currentController !== window.previousController);
      await page.locator(`.gallery-stage-${mode} .scene-mount > .stage`).waitFor();
      await nav();
      const before = { searches, workspaces };
      await page.locator('.session-item').click();
      await page.locator(`.gallery-archive .scene-host[data-demo="${mode}"] .stage`).waitFor();
      if (mode === 'board') {
        await page.locator('.gallery-archive .board-deck[data-current-page="3"]').waitFor();
        assert.equal(await page.locator('.gallery-archive .card').count(), 13);
        await page.locator('.gallery-board').hover();
        await page.getByRole('button', { name: '上一页', exact: true }).click();
        await page.locator('.board-deck[data-current-page="2"]').waitFor();
      } else if (mode === 'rejection')
        assert.equal(await page.locator('.gallery-archive .speaker-card').count(), 2);
      else if (mode === 'subagent') {
        await page
          .locator('.gallery-archive .task-entries')
          .getByText('42', { exact: true })
          .waitFor();
        assert.match(await page.locator('.task-files').textContent(), /result.txt/);
        assert.equal(await page.locator('.task-upload').count(), 0);
      } else
        await page
          .locator('.gallery-archive .injected-events')
          .getByText('已在 Unit 4 接收', { exact: true })
          .waitFor();
      assert.deepEqual(
        { searches, workspaces },
        before,
        'Opening history never executes tools or creates workspaces',
      );
      await page.getByRole('button', { name: 'Unit', exact: true }).click();
      await page.locator('.unit-view').waitFor();
      for (const width of mobile ? [320, 390, 768] : [1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          content: document.querySelector('.workspace-content').scrollWidth,
          contentWidth: document.querySelector('.workspace-content').clientWidth,
          controls: [...document.querySelectorAll('.workspace button')]
            .filter((el) => {
              const box = el.getBoundingClientRect();
              return box.width && (box.left < -1 || box.right > innerWidth + 1);
            })
            .map((el) => el.textContent),
        }));
        assert.ok(
          layout.doc <= width + 1 && layout.content <= layout.contentWidth + 1,
          `${mode}/${width}: archive has no overflow`,
        );
        assert.deepEqual(layout.controls, [], `${mode}/${width}: archive controls fit`);
      }
      await page.setViewportSize({ width: mobile ? 390 : 1440, height: 900 });
      if (process.env.GALLERY_TEST_SCREENSHOTS) {
        await mkdir(process.env.GALLERY_TEST_SCREENSHOTS, { recursive: true });
        await page.screenshot({
          path: `${process.env.GALLERY_TEST_SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-${mode}-archive.png`,
        });
      }
      await page.getByRole('button', { name: '开始新会话', exact: true }).click();
      await page.locator(`.gallery-stage-${mode} .gallery-guide`).waitFor();
      assert.equal(await page.locator('.gallery-archive').count(), 0);
      console.log(
        `History checked: ${mobile ? 'mobile' : 'desktop'}/${mode}, scoped list, final model title, restored scene, read-only archive, new session`,
      );
    }
    for (const mode of ['', ...Object.keys(labels)]) {
      await activate(mode);
      await waitTitle(`${mode ? labels[mode] : '主入口'}最终标题`);
      if (mobile) await page.locator('.mobile-navigation > header button').click();
    }
    assert.equal(counts.get('主入口'), 2);
    assert.ok(
      requests
        .filter((request) => request.transcript.startsWith('体验：说话人识别'))
        .some((request) => request.transcript.includes('登记为用户')),
    );
    assert.ok(
      requests
        .filter((request) => request.transcript.startsWith('体验：外部事件'))
        .some((request) => request.transcript.includes('快递已经送到门口')),
    );
    await page.reload();
    await page.locator('.gallery-stage-standalone').waitFor();
    assert.equal(
      await page.locator('.session-item').count(),
      0,
      'History lifetime stays the same as the main entrance',
    );
    await page.close();
  }
  assert.deepEqual(errors, [], 'No browser runtime errors');
} finally {
  await browser.close();
}
