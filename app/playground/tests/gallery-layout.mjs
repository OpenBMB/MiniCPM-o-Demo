import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { galleryDefaults } from './fixtures/gallery-defaults.mjs';

const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const errors = [];
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: mobile ? 390 : 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    let workspaceUnavailable = true;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/demos/_title', (route) =>
      route.fulfill({ json: { title: '布局测试' } }),
    );
    await page.route('**/v1/models', (route) =>
      route.fulfill({ json: { data: [{ id: 'preview' }] } }),
    );
    await page.route('**/api/demos/*/defaults', (route) =>
      route.fulfill({
        json: galleryDefaults(),
      }),
    );
    await page.route('**/api/demos/subagent/workspaces/**', (route) =>
      workspaceUnavailable
        ? route.fulfill({
            status: 503,
            json: {
              detail: 'subagent 未配置 SUBAGENT_CLAUDE_BIN / SUBAGENT_CLAUDE_SETTINGS，已禁用',
            },
          })
        : route.fulfill({ json: { path: 'preview', files: [] } }),
    );
    await page.route('**/api/demos/board/tools/display_object_on_board', (route) => {
      const { name } = route.request().postDataJSON();
      return route.fulfill({
        json: {
          query: name,
          image: {
            image_url:
              'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160"><rect width="200" height="160" fill="lightblue"/></svg>',
          },
          tool_response_content: 'displayed',
        },
      });
    });
    await page.goto(`${origin}/${mobile ? 'mobile/' : '?layout=desktop'}#gallery`);
    // Capture the real scene controller without adding test hooks to application code.
    await page.evaluate(async () => {
      const { SessionController } = await import('/shared/session/controller.ts');
      const mount = SessionController.prototype.mountScene;
      SessionController.prototype.mountScene = function (...args) {
        window.galleryController = this;
        return mount.apply(this, args);
      };
    });
    for (const mode of ['board', 'rejection', 'subagent', 'standalone']) {
      let draftBeforeStart = '';
      await page.evaluate((mode) => {
        location.hash = mode;
      }, mode);
      await page
        .locator(`.gallery-stage-${mode} .scene-mount > .stage`)
        .waitFor({ state: 'attached' });
      await page.waitForFunction(
        (mode) =>
          window.galleryController?.definition.id === mode &&
          window.galleryController.defaults &&
          !window.galleryController.snapshot().configLoading,
        mode,
      );
      assert.equal(await page.locator('.stage-side .transcript').isVisible(), true);
      assert.equal(await page.locator('.stage-dock .start-button').isVisible(), true);
      assert.equal(await page.locator('.interaction-dock').count(), 0);
      assert.equal(await page.locator('.gallery-prompts button').count(), 0);
      assert.equal(await page.locator('.stage-orb').count(), 0);
      assert.equal(await page.locator('.gallery-guide').isVisible(), true);
      assert.equal(await page.locator('.guide-steps li').count(), 3);
      assert.equal(await page.locator('.gallery-guide h2').textContent(), '玩法指南');
      assert.equal(await page.locator('.gallery-guide h2').isVisible(), true);
      assert.equal(await page.locator('.guide-example blockquote').count(), 2);
      assert.ok(
        (await page
          .locator('.gallery-guide h2')
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 14,
      );
      assert.ok(
        (await page
          .locator('.guide-steps strong')
          .first()
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 12,
      );
      if (process.env.GALLERY_TEST_SCREENSHOTS) {
        await mkdir(process.env.GALLERY_TEST_SCREENSHOTS, { recursive: true });
        await page.screenshot({
          path: `${process.env.GALLERY_TEST_SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-${mode}-guide.png`,
        });
      }
      if (mode === 'board') {
        assert.equal(await page.locator('.gallery-board .empty-state').isVisible(), true);
        assert.match(
          await page.locator('.gallery-board .empty-state').textContent(),
          /先说要展示什么/,
        );
      }
      if (mode === 'subagent') {
        const warning = page.locator('.workspace-content > .scene-notice');
        await warning.waitFor();
        assert.match(await warning.textContent(), /SUBAGENT_CLAUDE_BIN/);
        assert.equal(
          await page.locator('.task-stage .task-notice, .task-stage [role="alert"]').count(),
          0,
        );
        assert.equal(
          await warning.evaluate(
            (el) =>
              el.getBoundingClientRect().bottom <=
              document.querySelector('.gallery-stage').getBoundingClientRect().top,
          ),
          true,
        );
        const gaps = await warning.evaluate((el) => {
          const heading = document.querySelector('.connection-status').getBoundingClientRect();
          const banner = el.getBoundingClientRect();
          const stage = document.querySelector('.gallery-stage').getBoundingClientRect();
          return { above: banner.top - heading.bottom, below: stage.top - banner.bottom };
        });
        assert.ok(
          gaps.above >= 4,
          `Status and warning have breathing room: ${JSON.stringify(gaps)}`,
        );
        assert.ok(gaps.below >= 12, `Warning and content are separated: ${JSON.stringify(gaps)}`);
        await warning.getByRole('button', { name: '关闭提示', exact: true }).click();
        await warning.waitFor({ state: 'detached' });
        workspaceUnavailable = false;
        await page.evaluate(() => window.galleryController.scene.reset());
        await page.waitForFunction(() => window.galleryController.scene.state.ready);
      }
      if (mode === 'standalone') {
        assert.equal(await page.locator('.guide-example > span').textContent(), '试着发送');
        assert.equal(await page.locator('.event-stage .event-examples').count(), 0);
        assert.equal(await page.locator('.event-stage .task-empty').isVisible(), true);
        assert.equal(await page.locator('.composer .event-examples button').count(), 2);
        assert.equal(await page.locator('.composer-format').count(), 0);
        assert.equal(
          await page
            .locator('.composer .event-examples')
            .evaluate(
              (el) =>
                el.getBoundingClientRect().top >=
                document.querySelector('.composer textarea').getBoundingClientRect().bottom,
            ),
          true,
        );
        await page.locator('.composer .event-examples button').first().click();
        assert.match(await page.locator('.composer textarea').inputValue(), /快递/);
        const editor = page.locator('.composer textarea');
        assert.equal(await editor.isEnabled(), true);
        await editor.click();
        assert.equal(await editor.evaluate((el) => document.activeElement === el), true);
        await editor.press('End');
        await editor.pressSequentially(' edited before start');
        draftBeforeStart = await editor.inputValue();
        assert.match(draftBeforeStart, /edited before start$/);
        assert.equal(
          await page.getByRole('button', { name: '发送消息', exact: true }).isDisabled(),
          true,
        );
        await editor.press('Enter');
        assert.equal(
          await page.locator('.injected-events').count(),
          0,
          'Examples only fill the draft',
        );
        if (process.env.GALLERY_TEST_SCREENSHOTS) {
          await page.screenshot({
            path: `${process.env.GALLERY_TEST_SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-standalone-focused-editor.png`,
          });
        }
      }
      await page.evaluate(() => {
        const controller = window.galleryController;
        controller.fc = {
          ready: true,
          sendToolResult() {},
          sendStandaloneEvent(event) {
            window.lastInjectedEvent = event;
          },
        };
        controller.update({
          phase: 'listening',
          dirty: true,
          error: '',
          startedAt: Date.now(),
          timeline: Array.from({ length: 60 }, (_, i) => ({
            id: `speech-${i}`,
            kind: 'speech',
            text: `Preview speech ${i}`,
            open: false,
          })),
          units: [{ index: 1, inputs: [], spoken: 'Preview unit', actions: [], committed: true }],
        });
      });
      await page.locator('.stage-side .tl-speech').first().waitFor();
      await page.getByRole('button', { name: 'Unit', exact: true }).click();
      await page.locator('.stage-side .unit-view').waitFor();
      assert.equal(
        await page.locator('.unit-view').getByText('Preview unit', { exact: true }).isVisible(),
        true,
      );
      await page.getByRole('button', { name: '对话', exact: true }).click();
      if (mode === 'board') {
        const addCards = async (start, end) =>
          page.evaluate(
            ({ start, end }) => {
              for (let i = start; i < end; i++)
                window.galleryController.handleFc(
                  {
                    type: 'response.tool_call.done',
                    unit_index: i,
                    tool_call_id: `board-${i}`,
                    call: {
                      name: 'display_object_on_board',
                      arguments: { name: `Preview object ${i}` },
                    },
                  },
                  (error) => {
                    throw error;
                  },
                );
            },
            { start, end },
          );
        await addCards(0, 1);
        await page.locator('.gallery-board .card.ready').waitFor();
        const singleSize = await page.locator('.board-page .card').evaluate((el) => {
          const card = el.getBoundingClientRect();
          const page = el.parentElement.getBoundingClientRect();
          const css = getComputedStyle(el.parentElement);
          return {
            cardWidth: card.width,
            cardHeight: card.height,
            width: page.width,
            height: page.height,
            gap: parseFloat(css.gap),
          };
        });
        assert.ok(
          Math.abs(singleSize.cardWidth * 3 + singleSize.gap * 2 - singleSize.width) < 2,
          'One image uses one of three columns',
        );
        assert.ok(
          Math.abs(singleSize.cardHeight * 2 + singleSize.gap - singleSize.height) < 2,
          'One image uses one of two rows',
        );
        assert.equal(await page.locator('.board-slot').count(), 5);
        await addCards(1, 6);
        await page.locator('.gallery-board .card.ready').nth(5).waitFor();
        assert.equal(await page.locator('.gallery-board .empty-state').count(), 0);
        assert.equal(await page.locator('.gallery-board').isVisible(), true);
        const sixSize = await page.locator('.board-page .card').first().boundingBox();
        assert.ok(
          Math.abs(sixSize.width - singleSize.cardWidth) < 1 &&
            Math.abs(sixSize.height - singleSize.cardHeight) < 1,
          'Card size is stable from one to six images',
        );
        await addCards(6, 7);
        await page.locator('.board-deck[data-current-page="2"]').waitFor();
        assert.equal(await page.locator('.board-page:not([inert]) .card').count(), 1);
        assert.equal(await page.locator('.board-page-arrow.previous').count(), 1);
        assert.equal(await page.locator('.board-page-arrow.next').count(), 0);
        await addCards(7, 13);
        await page.locator('.board-deck[data-current-page="3"]').waitFor();
        await page.locator('.card.ready').nth(12).waitFor({ state: 'attached' });
        if (!mobile) {
          await page.mouse.move(0, 0);
          await page.waitForFunction(
            () => getComputedStyle(document.querySelector('.board-page-arrow')).opacity === '0',
          );
          await page.locator('.gallery-board').hover();
          await page.waitForFunction(
            () => getComputedStyle(document.querySelector('.board-page-arrow')).opacity === '1',
          );
        }
        await page.getByRole('button', { name: '上一页', exact: true }).click();
        await page.locator('.board-deck[data-current-page="2"]').waitFor();
        assert.equal(
          await page.locator('.board-page-arrow').count(),
          2,
          'Middle page has both arrows',
        );
        assert.equal(
          await page.locator('.board-page:not([inert]) .card strong').first().textContent(),
          'Preview object 6',
        );
        await page.getByRole('button', { name: '上一页', exact: true }).click();
        await page.locator('.board-deck[data-current-page="1"]').waitFor();
        assert.equal(await page.locator('.board-page-arrow.previous').count(), 0);
        assert.equal(await page.locator('.board-page-arrow.next').count(), 1);
        assert.equal(
          await page.locator('.board-page:not([inert]) .card strong').first().textContent(),
          'Preview object 0',
          'First page is preserved',
        );
        await page.getByRole('button', { name: '下一页', exact: true }).click();
        await page.locator('.board-deck[data-current-page="2"]').waitFor();
      }
      if (mode === 'rejection') {
        await page.evaluate(() => {
          const c = window.galleryController;
          for (const [i, text] of [
            '我将这个人登记为用户。',
            '这不是用户，是新的说话人 1，不回应。',
            '这是用户的声音，正常交流。',
          ].entries()) {
            c.handleFc({ type: 'response.think.begin', unit_index: i }, (error) => {
              throw error;
            });
            c.handleFc({ type: 'response.think.end', unit_index: i, full_text: text }, (error) => {
              throw error;
            });
          }
        });
        await page.locator('.speaker-card').nth(1).waitFor();
        assert.equal(
          await page
            .locator('.speaker-card.is-user.active')
            .evaluate((el) => getComputedStyle(el).boxShadow),
          'none',
        );
        const contained = await page.locator('.speaker-card.is-user.active').evaluate((el) => {
          for (const animation of el.getAnimations()) {
            animation.pause();
            animation.currentTime = 0;
          }
          const card = el.getBoundingClientRect();
          const host = el.closest('.scene-host').getBoundingClientRect();
          return card.left >= host.left && card.right <= host.right;
        });
        assert.equal(contained, true, 'Enlarged speaker card stays inside its scroll container');
      }
      if (mode === 'subagent') {
        await page.evaluate(() =>
          window.galleryController.scene.update({
            entries: Array.from({ length: 12 }, (_, i) => ({
              id: `task-${i}`,
              name: 'calculate',
              args: 'x'.repeat(300),
              status: 'done',
              result: `Task result ${i}`,
              unit: i,
            })),
          }),
        );
        await page.locator('.task-entries li').nth(11).waitFor();
        assert.equal(await page.locator('.task-upload').isVisible(), true);
      }
      if (mode === 'standalone') {
        const editor = page.locator('.composer textarea');
        assert.equal(
          await editor.inputValue(),
          draftBeforeStart,
          'Starting preserves the editable draft',
        );
        await page.evaluate(() => window.galleryController.update({ phase: 'generating' }));
        await editor.click();
        assert.equal(await editor.evaluate((el) => document.activeElement === el), true);
        await editor.press('End');
        await editor.pressSequentially(' edited after start');
        assert.match(await editor.inputValue(), /edited after start$/);
        assert.equal(
          await page.getByRole('button', { name: '发送消息', exact: true }).isEnabled(),
          true,
        );
        await page.locator('.composer textarea').fill('Preview event');
        await page.locator('.composer textarea').press('Enter');
        await page
          .locator('.injected-events')
          .getByText('Preview event', { exact: true })
          .waitFor();
        assert.equal(await page.evaluate(() => window.lastInjectedEvent.content), 'Preview event');
        assert.equal(await page.locator('.event-stage .task-empty').count(), 0);
        await page.evaluate(() =>
          window.galleryController.scene.onUnitStarted({
            unit_index: 7,
            standalone_events: [{ event_id: window.lastInjectedEvent.eventId }],
          }),
        );
        await page
          .locator('.injected-events')
          .getByText('已在 Unit 7 接收', { exact: true })
          .waitFor();
      }
      assert.equal(await page.locator('.workspace-header .endpoint-picker').count(), 0);
      assert.equal(await page.getByRole('button', { name: '协议与指标', exact: true }).count(), 0);
      assert.deepEqual(
        await page
          .locator('.workspace-actions > button')
          .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
        ['使用说明', '高级选项'],
      );
      assert.equal(await page.locator('.workspace-actions .lang-switch').isVisible(), true);
      if (process.env.GALLERY_TEST_SCREENSHOTS) {
        await mkdir(process.env.GALLERY_TEST_SCREENSHOTS, { recursive: true });
        await page.screenshot({
          path: `${process.env.GALLERY_TEST_SCREENSHOTS}/${mobile ? 'mobile' : 'desktop'}-${mode}.png`,
        });
      }
      for (const width of mobile ? [320, 390, 768] : [1440, 1024, 768]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await page.evaluate((mobile) => {
          const workspace = document.querySelector('.workspace-content');
          const button = document
            .querySelector('.stage-dock .start-button')
            .getBoundingClientRect();
          const stage = document.querySelector('.stage-left').getBoundingClientRect();
          return {
            doc: document.documentElement.scrollWidth,
            content: workspace.scrollWidth,
            width: innerWidth,
            contentWidth: workspace.clientWidth,
            board: (() => {
              const page = document.querySelector('.board-page:not([inert])');
              if (!page) return null;
              const card = page.querySelector('.card').getBoundingClientRect();
              const box = page.getBoundingClientRect();
              const gap = parseFloat(getComputedStyle(page).gap);
              return {
                width: Math.abs(card.width * 3 + gap * 2 - box.width),
                height: Math.abs(card.height * 2 + gap - box.height),
              };
            })(),
            centerOffset: Math.abs(
              button.x + button.width / 2 - (mobile ? innerWidth / 2 : stage.x + stage.width / 2),
            ),
          };
        }, mobile);
        assert.ok(
          layout.doc <= width && layout.content <= layout.contentWidth + 1,
          `${mode}/${width}: no horizontal overflow`,
        );
        assert.ok(
          layout.centerOffset < 1,
          `${mode}/${width}: start button stays centered below the scene`,
        );
        assert.ok(
          !layout.board || (layout.board.width < 2 && layout.board.height < 2),
          `${mode}/${width}: board keeps six equal slots`,
        );
      }
      await page.setViewportSize({ width: mobile ? 390 : 1440, height: 900 });
      await page.evaluate(() => {
        const c = window.galleryController;
        c.fc = null;
        c.stop();
      });
      console.log(
        `Gallery checked: ${mobile ? 'mobile' : 'desktop'}/${mode}, idle/live content, chat/Unit, simplified header and responsive layout`,
      );
    }
    await page.evaluate(() => {
      location.hash = '';
    });
    await page.locator('.main-workspace').waitFor();
    assert.equal(await page.locator('.gallery-stage, .gallery-workspace').count(), 0);
    if (!mobile)
      assert.equal(
        await page
          .locator('.main-stage')
          .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
        2,
      );
    await page.close();
  }
  assert.deepEqual(errors, [], 'No browser runtime errors');
} finally {
  await browser.close();
}
