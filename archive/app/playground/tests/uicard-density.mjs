// GALLERY_TEST_ORIGIN=http://127.0.0.1:9876 node playground/tests/uicard-density.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1050, height: 850 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route(/https:\/\/webrd0\d+\.is\.autonavi\.com\//, route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') }));
  await page.route('**/__density_test__', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/uicard/web/uicard.css"><style>*{box-sizing:border-box}body{margin:0;padding:24px;background:#f1f4f7}#sample{width:480px;height:480px}</style><body data-demo="uicard"><div class="uc-root"><div id="sample"></div></div></body></html>` }));
  await page.goto(`${origin}/__density_test__`);
  await page.evaluate(async () => {
    Object.assign(window, await import('/uicard/web/card-view.js'));
    window.draw = card => { document.querySelector('#sample').innerHTML = window.renderCard(card); window.fitCardText(document.querySelector('.card')); };
    window.measure = () => {
      const card = document.querySelector('.card'), body = card.querySelector('.card-body'), list = body.querySelector('.rows');
      const b = body.getBoundingClientRect(), r = list.getBoundingClientRect(), items = [...list.children].map(item => { const x = item.getBoundingClientRect(); return { top: x.top, bottom: x.bottom, height: x.height }; });
      return { height: body.clientHeight, overflow: body.scrollHeight > body.clientHeight + 1, dx: body.scrollWidth - body.clientWidth, cue: !!card.querySelector('.card-scroll-hint:not([hidden]):not(.is-at-end)'), density: card.dataset.rowDensity, scale: card.style.getPropertyValue('--fs-scale'), bodyTop: b.top, bodyBottom: b.bottom, listTop: r.top, listBottom: r.bottom, items, font: getComputedStyle(card.querySelector('.row-title')).fontSize };
    };
    await document.fonts.ready;
  });
  const results = [];
  const rows = Array.from({ length: 10 }, (_, i) => ({ title: `第 ${i + 1} 项 · 今日安排`, subtitle: '09:30 · 会议室 A', trailing: '已安排' }));
  for (let n = 1; n <= 7; n++) {
    await page.evaluate(rows => window.draw({ type: 'list', title: '今日安排', rows }), rows.slice(0, n));
    const m = await page.evaluate(() => window.measure()); results.push({ n, ...m });
    assert.equal(m.dx, 0); assert.equal(m.font, '15px'); assert.equal(m.scale, '');
    if (n <= 5) {
      assert.equal(m.overflow, false, `${n} standard rows should fit`); assert.equal(m.cue, false);
      assert.ok(Math.abs(m.listTop - m.bodyTop) <= 1 && Math.abs(m.listBottom - m.bodyBottom) <= 1, `${n} rows must fill available height`);
      assert.ok(m.items.every(item => item.bottom <= m.bodyBottom + 1));
    } else {
      assert.equal(m.overflow, true); assert.equal(m.cue, true);
      assert.ok(m.items[4].bottom <= m.bodyBottom + 1, 'at least five complete rows must remain visible');
      assert.ok(m.items[5].top < m.bodyBottom, 'show a glimpse of the next item');
      await page.locator('.card-body').evaluate(body => { body.scrollTop = body.scrollHeight; });
      await page.waitForFunction(() => document.querySelector('.card-scroll-hint').classList.contains('is-at-end'));
      await page.evaluate(() => { for (let i = 0; i < 5; i++) window.fitCardText(document.querySelector('.card')); });
      assert.equal(await page.locator('.card-scroll-hint:visible').count(), 0);
    }
  }
  assert.ok(results[0].items[0].height > results[2].items[0].height);
  assert.ok(results[2].items[0].height > results[4].items[0].height);
  // Layout recalculates in both directions rather than keeping a stale dense state.
  await page.evaluate(rows => window.draw({ type: 'list', title: '清单', rows }), rows.slice(0, 5));
  for (const size of [260, 480, 700, 480]) {
    await page.evaluate(size => { Object.assign(document.querySelector('#sample').style, { width: `${size}px`, height: `${size}px` }); window.fitCardText(document.querySelector('.card')); }, size);
    const m = await page.evaluate(() => window.measure());
    assert.equal(m.overflow, size === 260, `resize ${size}`);
    assert.equal(m.scale, '');
  }
  // Longer individual fields remain complete and scroll rather than shrinking or clipping.
  const longText = '必须保留的长字段内容'.repeat(160);
  await page.evaluate(text => window.draw({ type: 'list', title: '详细清单', rows: [{ title: text, subtitle: text, trailing: '长标签'.repeat(50) }] }), longText);
  assert.equal((await page.evaluate(() => window.measure())).overflow, true);
  assert.equal(await page.locator('.row-title').textContent(), longText);
  assert.equal((await page.evaluate(() => window.measure())).scale, '');
  const markers = [
    { name: '天安门广场', address: '北京市东城区东长安街', latitude: 39.907, longitude: 116.397 },
    { name: '北京首都国际机场', address: '北京市朝阳区机场高速公路', latitude: 40.08, longitude: 116.6 },
  ];
  const route = { mode: 'driving', distanceMeters: 28000, durationSeconds: 2400, path: markers };
  for (const title of ['驾车路线', '天安门广场 → 北京首都国际机场']) {
    await page.evaluate(card => window.draw(card), { type: 'map', provider: 'amap', title, markers, routes: [route] });
    const m = await page.evaluate(() => window.measure());
    assert.equal(m.overflow, false, `two endpoints must fit: ${title} ${JSON.stringify(m)}`);
    assert.equal(m.cue, false); assert.equal(m.scale, ''); assert.equal(m.font, '15px');
    assert.ok(await page.locator('.map-frame').evaluate(el => el.offsetHeight > 156), 'spare endpoint space must enlarge the map');
    assert.ok(m.items.every(item => item.bottom <= m.bodyBottom + 1));
    assert.ok(Math.abs(m.listTop - m.bodyTop) <= 1 && Math.abs(m.listBottom - m.bodyBottom) <= 1, 'endpoints must fill the remaining card height');
    for (const size of [700, 480]) {
      await page.evaluate(size => {
        Object.assign(document.querySelector('#sample').style, { width: `${size}px`, height: `${size}px` });
        for (let i = 0; i < 3; i++) window.fitCardText(document.querySelector('.card'));
      }, size);
      const resized = await page.evaluate(() => window.measure());
      assert.equal(resized.overflow, false);
      assert.ok(Math.abs(resized.items.at(-1).bottom - resized.bodyBottom) <= 1, 'resized endpoints must fill to the bottom');
      assert.equal(resized.scale, '');
    }
  }
  // Wrapped endpoint names use their natural height; the map receives the remainder.
  for (const repeats of [2, 3]) {
    await page.evaluate(({ markers, route, repeats }) => window.draw({ type: 'map', title: '路线',
      markers: markers.map(m => ({ ...m, name: '较长的地点名称用于验证自然换行'.repeat(repeats) })), routes: [route] }), { markers, route, repeats });
    const m = await page.evaluate(() => window.measure());
    assert.equal(m.overflow, false);
    assert.equal(m.scale, '');
    assert.ok(Math.abs(m.listBottom - m.bodyBottom) <= 1);
  }
  // Nearby/search cards fit three ordinary detailed places, or five short names.
  for (const [n, address] of [[3, '北京市东城区东长安街'], [5, '']]) {
    await page.evaluate(({ n, address }) => window.draw({ type: 'map', title: '附近的咖啡店', markers: Array.from({ length: n }, (_, i) => ({ name: `第 ${i + 1} 家咖啡店`, address, latitude: 39.9 + i * .001, longitude: 116.4 })) }), { n, address });
    const m = await page.evaluate(() => window.measure()); assert.equal(m.overflow, false, `map ${n} places`); assert.equal(m.scale, '');
  }
  // A long place title/address still has a readable full-content fallback.
  await page.evaluate(({ markers, route, text }) => window.draw({ type: 'map', title: '路线', markers: markers.map(m => ({ ...m, name: text, address: text })), routes: [route] }), { markers, route, text: longText });
  assert.equal((await page.evaluate(() => window.measure())).overflow, true);
  assert.equal(await page.locator('.row-title').first().textContent(), longText);
  if (process.env.UICARD_TEST_SCREENSHOTS) {
    await mkdir(process.env.UICARD_TEST_SCREENSHOTS, { recursive: true });
    for (const n of [1, 3, 5, 6]) { await page.evaluate(rows => window.draw({ type: 'list', title: '今日安排', rows }), rows.slice(0, n)); await page.locator('#sample').screenshot({ path: `${process.env.UICARD_TEST_SCREENSHOTS}/list-${n}.png` }); }
    await page.evaluate(card => window.draw(card), { type: 'map', provider: 'amap', title: '天安门广场 → 北京首都国际机场', markers, routes: [route] });
    await page.locator('#sample').screenshot({ path: `${process.env.UICARD_TEST_SCREENSHOTS}/map-route.png` });
  }
  assert.deepEqual(errors, []);
  console.log('PASS: List 1–5 fills and fits, 6+ shows five rows plus next-item peek; route endpoints and ordinary nearby places fit at full font size; resize, long fields and scroll cues remain robust.');
} finally { await browser.close(); }
