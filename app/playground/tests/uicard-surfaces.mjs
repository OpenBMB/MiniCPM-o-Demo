// GALLERY_TEST_ORIGIN=http://127.0.0.1:9876 node playground/tests/uicard-surfaces.mjs
// Exercises production CSS/rendering, never the study's layout adapters or map illustration.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1560, height: 1800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Keep the actual Leaflet iframe and geometry; make tile loading deterministic/offline.
  await page.route(/https:\/\/webrd0\d+\.is\.autonavi\.com\//, route => route.fulfill({
    contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.route('**/__surfaces_test__', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/uicard/web/uicard.css"><style>*{box-sizing:border-box}body{margin:0;background:#f1f4f7}.uc-root{display:grid!important;grid-template-columns:repeat(3,480px);gap:28px!important;padding:28px}.sample{width:480px;height:480px}</style><body data-demo="uicard"><div class="uc-root" id="samples"></div></body></html>` }));
  await page.goto(`${origin}/__surfaces_test__`);
  await page.evaluate(async () => {
    Object.assign(window, await import('/uicard/web/card-view.js'));
    Object.assign(window, await import('/playground/tests/fixtures/card-surfaces.js'));
    window.mount = card => {
      document.querySelector('#samples').innerHTML = `<div class="sample">${window.renderCard(card)}</div>`;
      const el = document.querySelector('.card'); window.fitCardText(el); return el;
    };
    window.draw = mode => {
      document.querySelector('#samples').innerHTML = window.types.map(([type]) => `<div class="sample">${window.renderCard(window.fixture(type, mode))}</div>`).join('');
      document.querySelectorAll('.card').forEach(window.fitCardText);
    };
    await document.fonts.ready;
  });
  for (const mode of ['normal', 'long', 'aliases', 'extreme', 'empty']) {
    await page.evaluate(mode => window.draw(mode), mode);
    const checks = await page.evaluate(() => [...document.querySelectorAll('.card')].map(card => {
      const body = card.querySelector('.card-body');
      const spilling = [...body.querySelectorAll('*')].filter(el => !el.closest('.anim-stage, svg') && el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className);
      return { type: card.className, height: body.clientHeight, dx: body.scrollWidth - body.clientWidth, spilling,
        overflow: body.scrollHeight > body.clientHeight + 1, scrollable: body.matches('.scroll,.fit-scroll'), hint: !!card.querySelector('.card-scroll-hint:not([hidden])') };
    }));
    if (mode === 'normal') {
      const backgrounds = await page.locator('.card').evaluateAll(cards => cards.map(card => getComputedStyle(card).backgroundImage));
      assert.equal(new Set(backgrounds).size, 1, 'all nine card surfaces must share the same light-blue palette');
    }
    for (const c of checks) {
      assert.ok(c.height >= 100 && c.dx <= 2, `${mode}: ${JSON.stringify(c)}`);
      assert.deepEqual(c.spilling, [], `${mode}: clipped field in ${c.type}`);
      if (c.overflow) assert.ok(c.scrollable && c.hint, `${mode}: undiscoverable overflow ${c.type}`);
    }
    await page.evaluate(() => document.querySelectorAll('.card-body').forEach(body => { body.scrollTop = body.scrollHeight; }));
    await page.waitForTimeout(60);
    assert.equal(await page.locator('.card-scroll-hint:not([hidden]):not(.is-at-end)').count(), 0);
    await page.evaluate(() => document.querySelectorAll('.card').forEach(card => { for (let i = 0; i < 3; i++) window.fitCardText(card); }));
    assert.equal(await page.locator('.card-scroll-hint:not([hidden]):not(.is-at-end)').count(), 0, `${mode}: repeated fit loses end position`);
  }
  await page.evaluate(() => window.draw('aliases'));
  assert.match(await page.locator('.card-stat').innerText(), /一小时四十分钟/);
  assert.match(await page.locator('.card-list').innerText(), /纯字符串项目/);
  assert.equal(await page.locator('.card-list .pill').last().innerText(), '0');
  assert.equal(await page.locator('.card-stat .stat-value').last().innerText(), '0');
  assert.match(await page.locator('.card-score').innerText(), /108/);
  assert.match(await page.locator('.card-custom').innerText(), /content 字符串/);
  // Independent lengths/counts, asymmetric teams, unbroken numbers, long headers and notes.
  const matrix = await page.evaluate(() => {
    const failures = []; let count = 0;
    for (const [type] of window.types) for (const length of [1, 25, 200, 1200]) for (const n of [1, 3, 9]) {
      const s = 'Ab中文0123'.repeat(Math.ceil(length / 8)).slice(0, length), card = window.fixture(type);
      Object.assign(card, { title: s, prompt: s, body: s, caption: s, status: s, note: s });
      if (type === 'stat') card.items = Array.from({ length: n }, () => ({ label: s, value: s }));
      if (type === 'list') card.rows = Array.from({ length: n }, () => ({ title: s, subtitle: s, trailing: s }));
      if (type === 'choice') card.options = Array.from({ length: n }, () => ({ label: s, hint: s }));
      if (type === 'custom') card.lines = Array(n).fill(s);
      if (type === 'score') { card.home = { name: s, score: s }; card.away = { name: '短队名', score: 0 }; }
      if (type === 'emoji') card.emoji = '🎉'.repeat(n);
      if (type === 'map') card.markers = Array.from({ length: n }, () => ({ name: s, address: s, latitude: 39.9, longitude: 116.4 }));
      const el = window.mount(card); for (let i = 0; i < 3; i++) window.fitCardText(el);
      const body = el.querySelector('.card-body');
      if (body.clientHeight < 100 || body.scrollWidth > body.clientWidth + 2 || (body.scrollHeight > body.clientHeight + 1 && !body.matches('.scroll,.fit-scroll'))) failures.push({ type, length, n, height: body.clientHeight, dx: body.scrollWidth - body.clientWidth });
      count++;
    }
    return { count, failures };
  });
  assert.deepEqual(matrix.failures, []);
  for (const card of [
    { type: 'hint', title: '标题', metrics: { unusual: '跨类型字段保留' } },
    { type: 'list', rows: [{ unexpected: '未知嵌套字段保留' }] },
    { type: 'stat', items: [{ label: '合法对象值', value: { unusual: '对象字段保留' } }] },
    { type: 'score', home: { name: '中国', unexpected: '球队附加字段保留' } },
    { type: 'hint', body: ['数组字段保留', { key: '值' }] },
    { type: 'custom', lines: [true, { value: ['数组嵌套字段保留'] }] },
  ]) {
    await page.evaluate(card => window.mount(card), card);
    assert.match(await page.locator('.fallback-fields').innerText(), /保留/);
  }
  await page.evaluate(() => window.mount({ type: 'hint', title: '<img src=x onerror="window.injected=true">', unknown: '<svg onload="window.injected=true">' }));
  assert.equal(await page.locator('.card img, .card svg[onload]').count(), 0);
  assert.equal(await page.evaluate(() => !!window.injected), false);
  // Numeric zero is content, including optional headings, captions and subtitles.
  const zeroFields = [
    [{ type: 'hint', title: 0, body: 0 }, '.hint p'],
    [{ type: 'emoji', emoji: '🎉', caption: 0 }, '.emoji p'],
    [{ type: 'animation', caption: 0 }, '.anim p'],
    [{ type: 'score', title: 0, status: 0, note: 0 }, '.foot-text'],
    [{ type: 'list', title: 0, rows: [{ title: 0, subtitle: 0, trailing: 0 }] }, '.row-sub'],
  ];
  for (const [card, selector] of zeroFields) {
    await page.evaluate(card => window.mount(card), card);
    assert.equal(await page.locator(selector).innerText(), '0');
  }
  // All five built-in states and six semantic tones remain reachable.
  for (const state of ['pulse', 'wave', 'spinner', 'success', 'thinking']) {
    await page.evaluate(state => window.mount({ type: 'animation', name: state, caption: '处理中' }), state);
    assert.equal(await page.locator(`.anim-${state} .anim-stage > *`).count() > 0, true);
    await page.evaluate(state => window.mount({ type: 'animation', name: state }), state);
    assert.equal(await page.locator('.fallback-fields').count(), 0, 'a standalone visual state must not expose card JSON');
  }
  const toneBackgrounds = [];
  for (const tone of ['neutral', 'info', 'success', 'warning', 'danger', 'brand']) {
    await page.evaluate(tone => window.mount({ type: 'hint', tone, body: '提示' }), tone);
    assert.equal(await page.locator(`.tone-${tone}`).count(), 1);
    toneBackgrounds.push(await page.locator('.card').evaluate(el => getComputedStyle(el).backgroundImage));
  }
  assert.equal(new Set(toneBackgrounds).size, 1, 'tone must not change the blue palette');
  // Real national-team flags with a platform font; mixed/unknown teams use two initials.
  await page.evaluate(() => window.mount({ type: 'score', home: { name: '中国男足', score: 2 }, away: { name: 'Japan women', score: 1 } }));
  const flags = await page.locator('.team-badge.flag').count();
  assert.ok(flags === 0 || flags === 2, 'asymmetric flags');
  if (process.env.UICARD_EXPECT_FLAGS) assert.equal(flags, 2, 'national flags disappeared');
  if (flags) assert.deepEqual(await page.locator('.team-badge.flag').allTextContents(), ['🇨🇳', '🇯🇵']);
  await page.evaluate(() => window.mount({ type: 'score', home: { name: '中国', score: 2 }, away: { name: '曼城', score: 1 } }));
  assert.equal(await page.locator('.team-badge.flag').count(), 0);
  assert.deepEqual(await page.locator('.team-badge').allTextContents(), ['中', '曼']);
  const noFlags = await page.evaluate(async () => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => null;
    try { const { renderCard } = await import('/uicard/web/card-view.js?no-flag-font'); return renderCard({ type: 'score', home: '中国', away: '日本' }); }
    finally { HTMLCanvasElement.prototype.getContext = original; }
  });
  assert.ok(!noFlags.includes('team-badge flag'));
  // A real Leaflet map: marker positions, route, popup escaping and persistent iframe state.
  await page.evaluate(() => {
    const card = window.fixture('map'); card.markers[0].name = '<img src=x onerror=alert(1)>';
    card.routes = [{ mode: 'walking', distanceMeters: 320, durationSeconds: 240, path: card.markers.slice(0, 2) }];
    window.mount(card);
  });
  const iframe = page.locator('iframe.map-frame');
  const frame = await (await iframe.elementHandle()).contentFrame();
  await frame.waitForFunction(() => window.L && document.querySelectorAll('.leaflet-marker-icon').length === 3);
  assert.equal(await frame.locator('.leaflet-overlay-pane path.leaflet-interactive').count(), 1);
  await frame.locator('.leaflet-marker-icon').first().click();
  assert.match(await frame.locator('.leaflet-popup-content').innerText(), /<img src=x/);
  assert.equal(await frame.locator('.leaflet-popup-content img').count(), 0);
  await frame.evaluate(() => { window.__cardMapState = 'preserved'; });
  await page.evaluate(() => { for (let i = 0; i < 5; i++) window.fitCardText(document.querySelector('.card')); });
  assert.equal(await frame.evaluate(() => window.__cardMapState), 'preserved', 'repeat fit reloads map');
  assert.equal(await iframe.count(), 1);
  // Long map headers also keep their live iframe through repeated fitting.
  await page.evaluate(() => { const card = window.fixture('map'); card.title = '长地图标题'.repeat(35); window.mount(card); });
  const longFrame = await (await page.locator('iframe.map-frame').elementHandle()).contentFrame();
  await longFrame.waitForFunction(() => window.L && document.querySelector('.leaflet-marker-icon'));
  await longFrame.evaluate(() => { window.__cardMapState = 'long-preserved'; });
  await page.evaluate(() => { for (let i = 0; i < 5; i++) window.fitCardText(document.querySelector('.card')); });
  assert.equal(await longFrame.evaluate(() => window.__cardMapState), 'long-preserved');
  // Verify the credentialled AMap path without calling the live vendor API.
  await page.evaluate(() => {
    window.setMapDisplayConfig({ amap_js_api_key: 'test-key', amap_js_security_code: 'test-code' });
    const html = window.renderCard(window.fixture('map'));
    window.__amapHtml = html;
    window.setMapDisplayConfig(null);
  });
  const amapHtml = await page.evaluate(() => window.__amapHtml);
  assert.match(amapHtml, /AMap\.Map/); assert.match(amapHtml, /test-code/);
  if (process.env.UICARD_TEST_SCREENSHOTS) {
    await mkdir(process.env.UICARD_TEST_SCREENSHOTS, { recursive: true });
    for (const mode of ['normal', 'long', 'aliases']) { await page.evaluate(mode => window.draw(mode), mode); await page.screenshot({ path: `${process.env.UICARD_TEST_SCREENSHOTS}/${mode}.png`, fullPage: true }); }
  }
  await page.evaluate(() => window.draw('normal'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('.card')].flatMap(el => el.getAnimations({ subtree: true })).every(a => a.playState !== 'running')));
  assert.deepEqual(errors, []);
  console.log(`PASS: production 45 fixtures + ${matrix.count} length/count cases, alias/unknown fields, escaping, flags (${flags}), all animation states, real Leaflet geometry/popups, persistent map iframe, AMap configuration and reduced motion.`);
} finally { await browser.close(); }
