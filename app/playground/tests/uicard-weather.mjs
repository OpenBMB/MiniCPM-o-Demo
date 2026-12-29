// GALLERY_TEST_ORIGIN=http://127.0.0.1:9876 node playground/tests/uicard-weather.mjs
// Works with the app server or a static server rooted at this repository.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.GALLERY_TEST_ORIGIN || 'http://127.0.0.1:9567';
const kinds = ['sunny', 'clear', 'cloudy', 'overcast', 'light-rain', 'rain', 'heavy-rain', 'showers', 'thunder', 'snow', 'heavy-snow', 'sleet', 'fog', 'haze', 'wind', 'sand'];
const names = ['晴', '晴', '晴间多云', '阴', '小雨', '中雨', '特大暴雨', '强阵雨', '雷阵雨并伴有冰雹', '中雪', '暴雪', '阵雨夹雪', '特强浓雾', '严重霾', '热带风暴', '强沙尘暴'];
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const errors = [], failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 1520, height: 1100 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('requestfailed', r => failures.push(r.url()));
  await page.route('**/__weather_test__', route => route.fulfill({contentType: 'text/html', body: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="/uicard/web/uicard.css"><style>*{box-sizing:border-box}body{margin:0;background:#f3f5f7}#grid{display:grid;grid-template-columns:repeat(4,360px);gap:20px;padding:20px}.sample{width:360px;height:360px}</style></head><body data-demo="uicard"><div class="uc-root"><div id="grid"></div></div></body></html>` }));
  await page.goto(`${origin}/__weather_test__`);
  await page.evaluate(async ({ kinds, names }) => {
    const { renderCard, fitCardText } = await import('/uicard/web/card-view.js');
    window.renderCard = renderCard;
    window.fitCardText = fitCardText;
    window.samples = kinds.map((condition, i) => ({type:'weather', city:'北京', condition, desc:names[i], temp:26, humidity:'42%', wind:'东北风≤3级', windDirection:'东北风', windPower:'≤3级'}));
    window.draw = cards => {
      document.querySelector('#grid').innerHTML = cards.map(card => `<div class="sample">${renderCard(card)}</div>`).join('');
      document.querySelectorAll('.card').forEach(fitCardText);
    };
    window.draw(window.samples);
    await Promise.all([...document.images].map(img => img.decode()));
    await document.fonts.ready;
  }, { kinds, names });
  assert.equal(await page.locator('.card-weather').count(), 16);
  const liveNames = await page.locator('.city p').allTextContents();
  assert.deepEqual(liveNames, names);
  assert.equal(await page.locator('.wx-icon').count(), 0);
  assert.equal(await page.locator('[data-kind="sunny"] .scene-art').evaluate(el => getComputedStyle(el).stroke), 'none');
  assert.equal(await page.locator('[data-kind="clear"] .scene-art').evaluate(el => getComputedStyle(el).stroke), 'none');
  assert.ok(await page.evaluate(() => document.getAnimations().length > 200));
  assert.equal(await page.locator('[data-kind="thunder"] .lightning-layer').evaluate(el => getComputedStyle(el).zIndex), '2');
  assert.equal(await page.locator('[data-kind="thunder"] .bolt').evaluate(el => getComputedStyle(el).opacity), '1');
  assert.ok(await page.locator('[data-kind="heavy-rain"] .cloud-main').evaluate(el => parseFloat(getComputedStyle(el).width) / el.closest('.card').clientWidth > .83));
  // The local cloud must decode at its native aspect ratio, not be stretched by global image rules.
  assert.ok(await page.locator('.cloud-main').first().evaluate(el => el.naturalWidth > 0 && Math.abs(el.clientWidth / el.clientHeight - el.naturalWidth / el.naturalHeight) < .02));
  assert.ok(await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
    return ids.length === new Set(ids).size;
  }));
  if (process.env.WEATHER_TEST_SCREENSHOTS) {
    await mkdir(process.env.WEATHER_TEST_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: `${process.env.WEATHER_TEST_SCREENSHOTS}/live.png`, fullPage: true });
  }
  await page.evaluate(() => {
    window.draw(window.samples.map(card => ({...card, high:26, low:18, dateLabel:'2026-11-07', windDirection:'东北风', windPower:'≤3级'})));
  });
  assert.equal(await page.locator('.temperature-range').count(), 16);
  assert.equal(await page.locator('.period').getByText('最高', {exact:true}).count(), 16);
  assert.equal(await page.locator('.period').getByText('最低', {exact:true}).count(), 16);
  assert.equal(await page.getByText('湿度', {exact:true}).count(), 0);
  if (process.env.WEATHER_TEST_SCREENSHOTS) await page.screenshot({path:`${process.env.WEATHER_TEST_SCREENSHOTS}/forecast.png`,fullPage:true});
  for (const size of [240, 320, 480, 720]) {
    await page.evaluate(size => {
      document.querySelector('#grid').style.gridTemplateColumns = `${size}px`;
      document.querySelectorAll('.sample').forEach(el => { el.style.width = `${size}px`; el.style.height = `${size}px`; });
      document.querySelectorAll('.card').forEach(window.fitCardText);
    }, size);
    for (const card of await page.locator('.card-weather').all()) {
      const b = await card.boundingBox(), temp = await card.locator('.temperature').boundingBox(), footer = await card.locator('.details').boundingBox();
      assert.ok(temp.y + temp.height < footer.y, `temperature overlaps footer at ${size}`);
      assert.ok(temp.x + temp.width < b.x + b.width, `temperature exceeds card at ${size}`);
      assert.ok(await card.locator('.city p').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
  }
  // Hostile tool text must remain text, including dates and metric values.
  await page.evaluate(() => window.draw([{type:'weather', condition:'thunder', city:'<img src=x onerror=alert(1)>', desc:'<svg onload=alert(1)>', dateLabel:'<img src=x>', humidity:'<img src=x>', wind:'<img src=x>'}, {type:'weather', condition:'something-new'}]));
  assert.equal(await page.locator('.city img, .city svg, .metric img').count(), 0);
  assert.equal(await page.locator('.temperature .number').first().textContent(), '—°');
  assert.equal(await page.locator('.card-weather').last().getAttribute('data-kind'), 'overcast');
  // Replacing cards discards their CSS animations rather than keeping detached WAAPI effects.
  await page.evaluate(() => window.draw([window.samples[8]]));
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.ok(await page.evaluate(() => document.getAnimations().every(a => a.playState === 'paused')));
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState === 'running'));
  const time = await page.evaluate(() => document.getAnimations().find(a => a.animationName === 'uc-wx-fall').currentTime);
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(t => document.getAnimations().find(a => a.animationName === 'uc-wx-fall').currentTime > t, time));
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  console.log('PASS: 16 scenes, source names, forecast range, responsive layout, local assets, opaque lightning, unique SVG IDs, escaping and motion lifecycle.');
} finally { await browser.close(); }
