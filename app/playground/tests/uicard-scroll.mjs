// Run against a static server rooted at the repository or the app server.
// GALLERY_TEST_ORIGIN=http://127.0.0.1:9876 node playground/tests/uicard-scroll.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/__scroll_test__', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/uicard/web/uicard.css">
    <style>*{box-sizing:border-box}body{background:#f3f5f7}#sample{width:480px;height:480px}</style>
    <body data-demo="uicard"><div class="uc-root"><div id="sample"></div></div></body></html>` }));
  await page.goto(`${origin}/__scroll_test__`);
  await page.evaluate(async () => {
    Object.assign(window, await import('/uicard/web/card-view.js'));
    window.setLang = (await import('/shared/core/i18n.js')).setLang;
    window.draw = card => {
      document.querySelector('#sample').innerHTML = window.renderCard(card);
      window.fitCardText(document.querySelector('.card'));
    };
    await document.fonts.ready;
  });
  const rows = Array.from({ length: 20 }, (_, i) => ({ title: `第 ${i + 1} 项`, subtitle: '这里是补充说明' }));
  const cards = [
    { type: 'list', title: '内容清单', rows },
    { type: 'choice', prompt: '请选择', options: rows },
    { type: 'stat', title: '多项数据', items: rows.map((row, i) => ({ label: row.title, value: i })) },
    { type: 'custom', title: '详细内容', lines: rows.map(row => row.title) },
    { type: 'hint', title: '长说明', body: '需要完整阅读的详细说明。'.repeat(250) },
  ];
  for (const card of cards) {
    await page.evaluate(card => window.draw(card), card);
    const body = page.locator('.card-body'), hint = page.locator('.card-scroll-hint');
    assert.equal(await hint.textContent(), '向下滚动查看更多 ↓');
    assert.equal(await hint.isVisible(), true, `${card.type}: missing initial cue`);
    assert.ok(await body.evaluate(el => el.classList.contains('fade-bottom')));
    const initialHeight = await body.evaluate(el => el.clientHeight);
    const bodyBox = await body.boundingBox(), hintBox = await hint.boundingBox();
    assert.ok(hintBox.y >= bodyBox.y + bodyBox.height, `${card.type}: cue overlaps content`);
    await body.evaluate(el => { el.scrollTop = el.scrollHeight / 2 - el.clientHeight / 2; });
    await page.waitForFunction(() => document.querySelector('.card-body').classList.contains('fade-top'));
    assert.equal(await hint.isVisible(), true);
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('.card-scroll-hint').classList.contains('is-at-end'));
    assert.equal(await hint.isVisible(), false, `${card.type}: cue persists at end`);
    assert.equal(await body.evaluate(el => el.classList.contains('fade-bottom')), false);
    assert.equal(await body.evaluate(el => el.clientHeight), initialHeight, `${card.type}: layout jumped`);
    // Repeated fitting must preserve the end position and avoid duplicate cues.
    await page.evaluate(() => { for (let i = 0; i < 3; i++) window.fitCardText(document.querySelector('.card')); });
    assert.equal(await hint.count(), 1);
    assert.equal(await hint.isVisible(), false);
    assert.ok(await body.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
    await body.evaluate(el => { el.scrollTop = 0; });
    await page.waitForFunction(() => !document.querySelector('.card-scroll-hint').classList.contains('is-at-end'));
    assert.equal(await hint.isVisible(), true);
  }
  // Five short rows should fit without a scroll cue.
  await page.evaluate(() => {
    Object.assign(document.querySelector('#sample').style, { width: '480px', height: '480px' });
    window.draw({ type: 'list', title: '刚好放得下', rows: ['一', '二', '三', '四', '五'] });
  });
  assert.equal(await page.locator('.card-body.scroll').count(), 0);
  assert.equal(await page.locator('.card-scroll-hint:visible').count(), 0);
  // Shrink to overflow, then expand again: the cue must not sustain its own overflow.
  for (const size of [260, 900, 260, 900]) {
    await page.evaluate(size => {
      Object.assign(document.querySelector('#sample').style, { width: `${size}px`, height: `${size}px` });
      window.fitCardText(document.querySelector('.card'));
    }, size);
    assert.equal(await page.locator('.card-scroll-hint:visible').count(), size === 260 ? 1 : 0);
  }
  await page.evaluate(() => {
    window.setLang('en');
    document.querySelector('#sample').style.height = '480px';
    window.draw({ type: 'list', title: 'List', rows: Array.from({ length: 30 }, () => 'Item') });
  });
  assert.equal(await page.locator('.card-scroll-hint').textContent(), 'Scroll down to see more ↓');
  assert.deepEqual(errors, []);
  console.log('PASS: scroll cues for list/choice/stat/custom/fallback, fade direction, stable layout, repeat fitting, resize and English.');
} finally {
  await browser.close();
}
