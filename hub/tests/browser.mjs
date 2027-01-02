import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  permissions: ['camera', 'microphone'],
});
const errors = [];
page.on('pageerror', (err) => {
  console.error(err);
  errors.push(err);
});
page.on('console', (msg) => {
  if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 180));
});
const url = process.env.DEMO_URL || 'http://127.0.0.1:18805';
page.setDefaultTimeout(7000);
const shot = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
};
await page.route('**/config', (route) =>
  route.fulfill({
    json: { ready: true, model: 'MiniCPM-o-5.5', maps: true, weather: true, iqs: true, tavily: true },
  }),
);
await page.route('**/tool', (route) => {
  const { name } = route.request().postDataJSON();
  const data = {
    maps_regeocode: { regeocode: { addressComponent: { province: '上海市' } } },
    get_weather: {
      city: 'Shanghai',
      localtime: '2026-12-31 13:05',
      reports: [
        {
          date: '2026-12-31 13:00',
          condition: 'Sunny',
          temp: 25,
          humidity: 58,
          wind: 'SE',
          windKph: 13.4,
        },
      ],
    },
    maps_text_search: {
      pois: [
        { name: '外滩', location: '121.49,31.24', address: '中山东一路' },
        { name: '外滩公园', location: '121.48,31.23' },
      ],
    },
    tavily_search: {
      query: 'news',
      results: [{ url: 'https://example.org', title: 'Test', content: 'Test news', score: 0.9 }],
    },
    iqs_search: { results: [{ title: 'Test', url: 'https://example.org', snippet: 'Test news' }] },
    maps_geo: { geocodes: [{ location: '121.49,31.24' }] },
    maps_direction_driving: {
      route: {
        paths: [
          {
            distance: '2200',
            duration: '360',
            steps: [{ instruction: 'Drive south', polyline: '121.49,31.24;121.48,31.23' }],
          },
        ],
      },
    },
  }[name];
  return route.fulfill({ json: data ? { content: JSON.stringify(data) } : { error: 'No basemap' } });
});
const sessions = [];
await page.routeWebSocket('**/realtime?*', (ws) => {
  const history = [];
  const send = (frame) => ws.send(JSON.stringify(frame));
  const session = { url: ws.url(), send, history, inputTimes: [] };
  sessions.push(session);
  ws.onMessage((raw) => {
    const msg = JSON.parse(raw);
    history.push(msg);
    if (msg.type === 'input.append') session.inputTimes.push(Date.now());
    if (msg.type === 'session.init') {
      session.init = msg.payload;
      send({ type: 'session.created', session_id: 'simulated-session' });
    }
    if (
      msg.type === 'input.append' &&
      session.init?.system?.tools === undefined &&
      session.init.fc_duplex
    ) {
      const audio = Buffer.from(new Float32Array(12000).fill(0.01).buffer).toString('base64');
      send({
        type: 'response.spoken.delta',
        steps: [{ kind: 'text', text: 'The house came home.' }],
        audio,
      });
      send({ type: 'response.spoken.end', reason: 'turn_eos' });
      send({ type: 'response.unit.metrics' });
    }
  });
});
const current = () => sessions.at(-1);
const wait = async (fn, title) => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await page.waitForTimeout(60);
  }
  throw Error('Timeout: ' + title);
};
const click = (selector) => page.locator(selector).first().click();
const camera = page.getByRole('switch', { name: '摄像头' });
async function openCamera() {
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  await camera.click();
  await page.locator('.camera-switch[aria-checked="true"]').waitFor();
  return page.locator('.screen video').evaluateHandle((v) => v.srcObject.getVideoTracks()[0]);
}
const scene = async (id, lang = 'zh') => {
  await page.goto(url + '/#' + id);
  await page.locator('.primary').waitFor();
  await page.locator('.call-language select').selectOption(lang);
  await shot(id + '-intro');
};
const start = async (voice, names) => {
  const count = sessions.length;
  await click('.primary');
  await page.locator('.caption-toggle').waitFor();
  assert.equal(sessions.length, count + 1);
  const s = current();
  assert.equal(s.init.voice, voice);
  assert.equal(s.init.protocol_version, '5');
  assert(!JSON.stringify(s.init.system.segments).includes('{{utc_time}}'));
  assert.deepEqual(
    (s.init.system.tools ?? []).map((t) => t.function.name),
    names,
  );
  assert(!s.url.includes('ref_audio_lang'));
  await wait(() => s.history.find((f) => f.type === 'input.append'), 'input.append');
  const input = s.history.find((f) => f.type === 'input.append').input;
  assert.equal(Buffer.from(input.audio_base64, 'base64').length, 64000);
  assert.equal(input.sample_rate, undefined);
  assert.equal(input.max_slice_nums, undefined);
  assert.equal(s.init.system.segments[1].audio.data, s.init.tts_prompt_audio.data);
  const reference = await readFile('src/voices/' + voice + '.wav', 'base64');
  assert(s.init.tts_prompt_audio.data === reference, 'Wrong reference audio');
  assert.equal(input.video_frames?.length ?? 0, s.url.includes('omni') ? 1 : 0);
};
let seq = 0;
async function tool(name, args) {
  const s = current(),
    id = 'c' + ++seq;
  const event = { tool_call_id: id, call: { name, arguments: JSON.stringify(args) } };
  s.send({ ...event, type: 'response.tool_call.begin' });
  s.send({ ...event, type: 'response.tool_call.done' });
  s.send({ ...event, type: 'response.tool_call.done' });
  const results = () => s.history.filter((f) => f.type === 'input.tool_result' && f.tool_call_id === id);
  await wait(() => results().length, 'tool ' + name);
  await page.waitForTimeout(65);
  assert.equal(results().length, 1);
  const value = results()[0].content;
  assert(!value.includes('"error":'), value);
  return value;
}
try {
  await page.goto(url);
  await page.locator('.tile').first().waitFor();
  // One folder per scene plus Daily Assistant.
  const folders = await readdir('src/scenes', { withFileTypes: true });
  const count = folders.filter((f) => existsSync('src/scenes/' + f.name + '/definition.ts')).length + 1;
  assert.equal(await page.locator('.tile').count(), count);
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('.switch button[aria-pressed=true]').innerText(), 'EN');
  await page.getByRole('heading', { name: 'Daily Assistant' }).waitFor();
  await shot('home');
  await click('.locale');
  assert.equal(await page.locator('.scene-actions a').getAttribute('href'), '#daily');
  await page.getByLabel('下一个场景').click();
  assert.equal(await page.locator('.scene-actions a').getAttribute('href'), '#play-fruit');
  await page.getByLabel('上一个场景').click();
  assert.equal(await page.locator('.scene-actions a').getAttribute('href'), '#daily');
  await scene('daily', 'en');
  const sources = page.locator('.source-menu select');
  const standard = page.getByRole('radio', { name: '普通' });
  const hd = page.getByRole('radio', { name: '高清' });
  const previewOn = () => page.locator('.camera-switch[aria-checked=true]').waitFor();
  await previewOn();
  assert(await standard.isChecked());
  await hd.hover();
  await page.getByRole('tooltip').waitFor();
  await hd.click();
  await page.waitForFunction(() => document.querySelector('.screen video').videoWidth === 1280);
  assert(await hd.isChecked());
  assert(await page.getByRole('tooltip').isHidden());
  const entryFooter = await page.locator('footer').innerText();
  async function checkDailyReset() {
    const count = sessions.length;
    await previewOn();
    await page.getByText('仅本地预览').waitFor();
    assert.equal(await sources.inputValue(), 'camera');
    assert.equal(await page.locator('.tools').getAttribute('aria-pressed'), 'true');
    assert(await hd.isChecked());
    assert.equal(await page.locator('footer').innerText(), entryFooter);
    assert.equal(sessions.length, count);
    assert.equal(await page.locator('.dc-board').count(), 0);
  }
  await shot('daily-hd');
  await page.setViewportSize({ width: 1024, height: 720 });
  await shot('daily-hd-compact');
  await page.setViewportSize({ width: 1280, height: 800 });
  await sources.selectOption('screen');
  assert(await standard.isChecked());
  await sources.selectOption('file');
  assert(await standard.isHidden());
  await page.locator('.video-picker').waitFor();
  await sources.selectOption('camera');
  await previewOn();
  assert(await hd.isChecked());
  await camera.click();
  assert(await hd.isHidden());
  const orb = page.locator('.ribbon canvas');
  const checkState = async (state) =>
    page.locator('.ribbon canvas[data-state="' + state + '"]').waitFor({ state: 'attached' });
  await checkState('idle');
  assert(['webgl2', 'webp'].includes(await orb.getAttribute('data-renderer')));
  console.log('Orb renderer', await orb.getAttribute('data-renderer'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.ribbon img[src="/idle-still.webp"]').waitFor();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const preview = await openCamera();
  await page.getByText('仅本地预览').waitFor();
  assert.equal(sessions.length, 0);
  await shot('daily-preview');
  await camera.click();
  assert.equal(await preview.evaluate((t) => t.readyState), 'ended');
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  await start('en', ['get_client_location', 'get_weather', 'map_search', 'show_card', 'tavily_search']);
  assert(current().url.includes('mode=audio'));
  await checkState('listening');
  const canvas = await orb.elementHandle();
  await shot('listening');
  await page.getByLabel('静音').click();
  await checkState('idle');
  await page.getByLabel('静音').click();
  current().send({ type: 'response.think.begin' });
  await checkState('querying');
  await page.waitForTimeout(860);
  await shot('querying');
  current().send({ type: 'response.think.end' });
  const voice = Buffer.from(new Float32Array(48000).fill(0.001).buffer).toString('base64');
  current().send({
    type: 'response.spoken.delta',
    audio: voice,
    steps: [{ kind: 'text', text: 'How can I help you today?' }],
  });
  current().send({ type: 'response.spoken.end', reason: 'turn_eos' });
  await checkState('speaking');
  await page.waitForTimeout(1040);
  await shot('speaking');
  assert.equal(await page.locator('.turn-cue').innerText(), '正在回复');
  assert.equal(await page.locator('.ribbon button').count(), 0);
  await checkState('listening');
  await page.context().grantPermissions(['camera', 'microphone', 'geolocation']);
  await page.context().setGeolocation({ latitude: 31.24, longitude: 121.48 });
  const user = JSON.parse(await tool('get_client_location', {}));
  assert.equal(user.city, '上海市');
  const weather = JSON.parse(await tool('get_weather', { city: 'Shanghai' }));
  assert.equal(weather.cards[0].card_id, 'w1');
  assert.equal(await page.locator('.result').count(), 0);
  await tool('show_card', { card_id: 'w1' });
  await page.locator('footer .ribbon').waitFor();
  assert(await orb.evaluate((node, before) => node === before, canvas));
  await page.locator('.dc-weather-metrics dd').nth(2).waitFor();
  assert.equal(await page.locator('.dc-temperature').innerText(), '25°C');
  assert.equal(await page.locator('.dc-weather-metrics dd').nth(2).innerText(), '13.4 km/h');
  await shot('weather');
  current().send({ type: 'response.spoken.delta', audio: voice });
  await checkState('speaking');
  await page.getByLabel('返回对话').click();
  await page.locator('.voice-stage .ribbon').waitFor();
  assert.equal(await orb.getAttribute('data-state'), 'speaking');
  current().send({ type: 'response.spoken.end', reason: 'turn_eos' });
  assert(await orb.evaluate((node, before) => node === before, canvas));
  const news = JSON.parse(
    await tool('tavily_search', { query: 'news', topic: 'news', time_range: 'week' }),
  );
  assert.equal(news.results[0].url, 'https://example.org');
  assert.equal(news.results[0].content, 'Test news');
  await tool('map_search', { operation: 'search', query: '外滩' });
  await tool('show_card', { card_id: 'm1' });
  await page.locator('.dc-pin').first().waitFor();
  await page.locator('.dc-stop').last().click();
  await page.locator('.dc-pin.is-selected').waitFor();
  await shot('map');
  await page.getByLabel('上一张卡片').click();
  await page.locator('.result[data-type=weather]').waitFor();
  await page.getByLabel('下一张卡片').click();
  await tool('map_search', {
    operation: 'route',
    origin: '外滩',
    destination: '121.48,31.23',
    mode: 'driving',
  });
  await tool('show_card', { card_id: 'm2' });
  await page.locator('.dc-route-inline-summary').waitFor();
  await page.getByText('Drive south').waitFor();
  assert(await page.locator('.dc-card-focus').evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
  await shot('route');
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.locator('.dc-pin').first().waitFor();
  await shot('route-compact');
  await page.setViewportSize({ width: 1280, height: 800 });
  await tool('show_card', {
    card: { type: 'score', home: { name: 'A', score: 1 }, away: { name: 'B', score: 2 } },
  });
  await page.locator('.dc-score').waitFor();
  await shot('score');
  const cards = [
    {
      type: 'list',
      title: '周末出游清单',
      rows: [
        { label: '咖啡店', subtitle: '安福路', trailing: '¥35' },
        { label: '美术馆', subtitle: '周日闭馆', trailing: '预约' },
        { label: '公园', trailing: '免费' },
      ],
    },
    {
      type: 'choice',
      prompt: '选一种交通方式',
      options: [
        { label: '步行', hint: '20 分钟', selected: true },
        { label: '骑行', recommended: true },
      ],
    },
    { type: 'hint', title: '出行提醒', tone: 'warning', body: '返程时可能下雨，记得带伞。' },
    { type: 'animation', title: '节奏', name: 'wave', caption: '跟随节奏呼吸' },
    { type: 'custom', title: '下午安排', emoji: '☕', lines: ['沿着河边散步', '在咖啡馆休息'] },
    {
      type: 'stat',
      title: '今日运动',
      items: [
        { label: '步数', value: 8500, unit: '步' },
        { label: '运动时长', value: 0, unit: '分钟' },
      ],
    },
    { type: 'emoji', title: '达成目标', emoji: '⭐️', caption: '做得好！' },
  ];
  for (const card of cards) {
    await tool('show_card', { card });
    await page.locator('.result[data-type="' + card.type + '"]').waitFor();
    await page.locator('.dc-card-pills [aria-pressed=true]').waitFor();
    if (card.type === 'list') assert.equal(await page.locator('.dc-row-copy').count(), 3);
    if (card.type === 'choice') await page.locator('.dc-row[data-selected]').waitFor();
    if (card.type === 'animation') await page.locator('[data-motion=wave]').waitFor();
    if (card.type === 'stat')
      assert.equal(await page.locator('.dc-metric-value').last().innerText(), '0');
    await shot('card-' + card.type);
  }
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.locator('.dc-switch-card').filter({ hasText: '周末出游清单' }).click();
  await shot('list-compact');
  await page.locator('.dc-switch-card').first().click();
  await page.locator('.dc-temperature').waitFor();
  await shot('weather-compact');
  await page.setViewportSize({ width: 1280, height: 800 });
  await click('.end');
  await checkDailyReset();
  await shot('daily-ended');
  await start('en', ['get_client_location', 'get_weather', 'map_search', 'show_card', 'tavily_search']);
  assert.equal(current().init.max_slice_nums, 4);
  const hdInput = current().history.find((f) => f.type === 'input.append').input;
  assert.equal(hdInput.max_slice_nums, undefined);
  assert.deepEqual(
    await page.evaluate(async (jpeg) => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + jpeg;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, hdInput.video_frames[0]),
    [1280, 720],
  );
  const videoPage = page.locator('.video-tabs button').first();
  const resultPage = page.locator('.video-tabs button').last();
  const stage = page.locator('.stage-pages');
  const originalCamera = await page
    .locator('.screen video')
    .evaluateHandle((v) => v.srcObject.getVideoTracks()[0]);
  const checkResults = async () => {
    await page.locator('.stage-pages[data-results] .dc-board').waitFor();
    await stage.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.equal(await resultPage.getAttribute('aria-pressed'), 'true');
    const pane = await page.locator('.dc-board').boundingBox();
    const preview = await page.locator('.screen').boundingBox();
    assert(preview.width > 0 && preview.height > 0 && pane.height > 0);
    assert(pane.x + pane.width <= preview.x, 'Card overlaps video');
  };
  assert(await resultPage.isDisabled());
  await stage.evaluate((el) => {
    const animate = el.animate.bind(el);
    window.slides = [];
    el.animate = (frames, options) => {
      window.slides.push(frames[0].transform);
      return animate(frames, options);
    };
  });
  await tool('show_card', { card: cards[0] });
  await checkResults();
  assert.deepEqual(await page.evaluate(() => window.slides), ['translateX(100%)']);
  await shot('daily-video-results');
  await tool('show_card', { card: cards[2] });
  await page.locator('.dc-result[data-type=hint]').waitFor();
  assert.equal(await page.evaluate(() => window.slides.length), 1);
  await page.getByLabel('上一张卡片').click();
  await page.locator('.dc-result[data-type=list]').waitFor();
  await click('.expand-video');
  await page.locator('.dc-board').waitFor({ state: 'detached' });
  assert.equal(await videoPage.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.slides.at(-1)), 'translateX(-100%)');
  await resultPage.click();
  await checkResults();
  await page.locator('.dc-result[data-type=list]').waitFor();
  await page.setViewportSize({ width: 1024, height: 720 });
  await checkResults();
  await shot('daily-video-results-compact');
  await click('footer .ribbon button');
  await page.locator('.dc-board').waitFor({ state: 'detached' });
  await click('footer .ribbon button');
  await checkResults();
  await click('.dc-floating-close-corner');
  await page.locator('.dc-board').waitFor({ state: 'detached' });
  assert(
    await page
      .locator('.screen video')
      .evaluate(
        (v, t) => v.srcObject.getVideoTracks()[0] === t && t.readyState === 'live',
        originalCamera,
      ),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await click('.end');
  await checkDailyReset();
  assert.equal(await originalCamera.evaluate((t) => t.readyState), 'ended');
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async ({ video }) => {
      const canvas = document.createElement('canvas');
      canvas.width = video.width.max;
      canvas.height = video.height.max;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      window.sharedStream = canvas.captureStream(1);
      return window.sharedStream;
    };
  });
  await start('en', ['get_client_location', 'get_weather', 'map_search', 'show_card', 'tavily_search']);
  const liveSession = current();
  await click('.switch-video');
  await page.getByRole('button', { name: '切换到摄像头' }).waitFor();
  const switchAt = liveSession.history.length;
  await wait(
    () => liveSession.history.slice(switchAt).some((f) => f.type === 'input.append'),
    'screen frame',
  );
  assert.equal(liveSession.init.max_slice_nums, 4);
  assert.equal(await page.locator('.screen video').evaluate((v) => v.videoWidth), 640);
  await tool('show_card', { card: cards[2] });
  await checkResults();
  assert(await page.locator('.screen video').evaluate((v) => v.srcObject === window.sharedStream));
  await videoPage.click();
  await page.locator('.dc-board').waitFor({ state: 'detached' });
  await click('.switch-video');
  await previewOn();
  assert.equal(current(), liveSession);
  assert.equal(await page.evaluate(() => window.sharedStream.getTracks()[0].readyState), 'ended');
  await click('.switch-video');
  await page.getByRole('button', { name: '切换到摄像头' }).waitFor();
  await page.getByLabel('静音').click();
  await page.evaluate(() => {
    const t = window.sharedStream.getVideoTracks()[0];
    t.stop();
    t.dispatchEvent(new Event('ended'));
  });
  await wait(
    () => current() !== liveSession && current().history.some((f) => f.type === 'input.append'),
    'audio resume',
  );
  assert(current().url.includes('mode=audio'));
  const restored = current().history.find((f) => f.type === 'input.append').input;
  assert.equal(restored.video_frames, undefined);
  assert(Buffer.from(restored.audio_base64, 'base64').every((n) => !n));
  await click('.end');
  await checkDailyReset();
  await page.locator('.call-language select').selectOption('zh');
  await start('zh', ['get_client_location', 'get_weather', 'map_search', 'show_card', 'web_search']);
  const chineseNews = JSON.parse(await tool('web_search', { query: '新闻' }));
  assert.deepEqual(chineseNews.results, [{ title: 'Test', snippet: 'Test news' }]);
  await click('.end');
  await previewOn();
  console.log('Daily Assistant passed');
  await scene('answer');
  assert.deepEqual(await page.locator('.video-choice button').allTextContents(), ['摄像头', '共享屏幕']);
  assert.equal(await sources.locator('option[value=file]').count(), 0);
  await click('.settings-trigger');
  const sheet = page.getByRole('dialog', { name: '通话设置' });
  await sheet.waitFor();
  assert.equal(await sheet.locator('option[value=file]').count(), 0);
  await click('.refresh-devices');
  await shot('settings');
  await sheet.getByRole('switch', { name: '开发者选项' }).click();
  const bufferToggle = sheet.getByRole('switch', { name: '播放缓冲' });
  assert(await bufferToggle.isChecked());
  assert.equal(await sheet.getByLabel('缓冲时长').inputValue(), '200');
  await bufferToggle.click();
  await click('.mode-settings');
  assert.match(await sheet.locator('.current-mode').innerText(), /voice=zh/);
  await shot('mode-settings');
  assert.equal(await sheet.getByLabel('帧编码质量').inputValue(), '0.7');
  assert.equal(await sheet.getByLabel('摄像头分辨率').inputValue(), '640');
  assert.equal(await sheet.getByLabel('屏幕共享分辨率').inputValue(), '640');
  assert.equal(await sheet.getByLabel('切片数').inputValue(), '2');
  await sheet.getByLabel('切片数').selectOption('3');
  await shot('advanced');
  await sheet.getByLabel('返回通话设置').click();
  await sheet.getByRole('switch', { name: '播放缓冲' }).waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  assert(await page.locator('.primary').isDisabled());
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const getMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async () => {
      devices.getUserMedia = getMedia;
      throw new DOMException('Denied', 'NotAllowedError');
    };
  });
  await camera.click();
  await page.getByText('请在浏览器中允许使用摄像头后重试。').waitFor();
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  assert(await page.locator('.primary').isDisabled());
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const getMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      devices.getUserMedia = getMedia;
      await new Promise((resolve) => {
        window.grantCamera = resolve;
      });
      const media = await getMedia(constraints);
      window.delayedTrack = media.getVideoTracks()[0];
      return media;
    };
  });
  await camera.click();
  await page.getByText('摄像头开启中…').waitFor();
  await camera.click();
  await page.evaluate(() => window.grantCamera());
  await page.waitForFunction(() => window.delayedTrack?.readyState === 'ended');
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  const switched = await openCamera();
  await sources.selectOption('screen');
  assert.equal(await switched.evaluate((t) => t.readyState), 'ended');
  await sources.selectOption('camera');
  const beforeCall = await openCamera();
  await click('.settings-trigger');
  await click('.mode-settings');
  assert.equal(await sheet.getByLabel('切片数').inputValue(), '2');
  await sheet.getByLabel('切片数').selectOption('3');
  await page.keyboard.press('Escape');
  await start('zh', ['point_at', 'add_time']);
  assert.equal(current().init.max_slice_nums, 3);
  assert.match(current().init.system.segments[0].text, /^你处于/);
  await click('.settings-trigger');
  assert(await sheet.getByLabel('麦克风').isDisabled());
  await click('.metrics-settings');
  await sheet.getByText('simulated-session').waitFor();
  await sheet.getByText('通话中', { exact: true }).waitFor();
  await sheet.getByText('连接状态').waitFor();
  await shot('judge-metrics');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '对话', exact: true }).click();
  await page.locator('.text-note input').fill('my choices');
  await page.keyboard.press('Enter');
  await wait(
    () =>
      current().history.some((f) => f.type === 'input.standalone_event' && f.content === 'my choices'),
    'text event',
  );
  assert.equal(await page.getByLabel('静音').getAttribute('aria-pressed'), 'false');
  const emit = (unit_index, event, fields = {}) =>
    current().send({ type: 'response.' + event, unit_index, ...fields });
  for (let n = 1; n <= 3; n++) emit(n, 'unit.committed');
  const note = current().history.find((f) => f.type === 'input.standalone_event');
  emit(4, 'unit.started', { standalone_events: [{ event_id: note.event_id }] });
  emit(4, 'spoken.delta', { steps: [{ kind: 'text', text: '请选择左边的球。' }] });
  emit(4, 'spoken.end', { reason: 'turn_eos' });
  emit(4, 'think.end', { full_text: '指向左边的球。' });
  emit(4, 'tool_call.delta', {
    tool_call_id: 'ball',
    call: { name: 'point_at' },
    delta: '{"x":100,"y":300}',
  });
  await page.locator('.timeline').getByText('请选择左边的球。').waitFor();
  await click('.panel-tabs button:last-child');
  const list = page.locator('.unit-list');
  await list.getByText('Unit 1–3 · 聆听').waitFor();
  const record = list.locator('.unit-card[data-activity="speak think tool_call"]');
  for (const label of [
    'Unit 4',
    '进行中',
    'input_event',
    'my choices',
    'ai_spoken',
    '请选择左边的球。',
    'ai_non_spoken',
    '指向左边的球。',
    'tool_call · point_at',
  ]) {
    await record.getByText(label, { exact: true }).waitFor();
  }
  await click('.unit-ruler button[aria-label="Unit 4"]');
  await page.locator('.unit-peek').getByText('my choices').waitFor();
  await shot('unit-view');
  await page.keyboard.press('Escape');
  await page.locator('.unit-peek').waitFor({ state: 'detached' });
  emit(4, 'unit.committed');
  await record.getByText('进行中').waitFor({ state: 'hidden' });
  await click('.unit-group summary');
  await list.getByText('Unit 2', { exact: true }).waitFor();
  for (let n = 5; n <= 14; n++) {
    emit(n, 'think.end', { full_text: '单元记录'.repeat(30) });
    emit(n, 'unit.committed');
  }
  await list.getByText('Unit 14', { exact: true }).waitFor();
  assert.equal(await page.locator('.unit-ruler > button').count(), 12);
  const atEnd = () =>
    page.waitForFunction(() => {
      const el = document.querySelector('.unit-list');
      return el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    });
  await atEnd();
  await list.evaluate((el) => (el.scrollTop = 0));
  await page.locator('.unit-follow').waitFor();
  emit(15, 'unit.committed');
  await list.getByText('Unit 15', { exact: true }).waitFor();
  assert.equal(await list.evaluate((el) => el.scrollTop), 0);
  await click('.unit-follow');
  await page.waitForFunction(() => !document.querySelector('.unit-follow'));
  await atEnd();
  const expand = list.locator('.unit-expand').last();
  await expand.click();
  assert.equal(await expand.getAttribute('aria-expanded'), 'true');
  await click('.panel-tabs button:first-child');
  assert(
    await page.evaluate(
      () =>
        document.querySelector('.history-panel').getBoundingClientRect().left >=
        document.querySelector('main').getBoundingClientRect().right,
    ),
  );
  assert.equal(
    JSON.parse(await tool('add_time', { start_time: '23:50', duration_minutes: 20 })).end_time,
    '00:10',
  );
  await tool('point_at', { x: 430, y: 260 });
  await page.locator('.glow').waitFor();
  await shot('answer');
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.waitForTimeout(430);
  await shot('answer-live-compact');
  assert(
    await page
      .locator('footer')
      .evaluate(
        (el) => el.getBoundingClientRect().bottom <= innerHeight && el.clientWidth >= el.scrollWidth,
      ),
  );
  assert(
    await page
      .locator('.glow')
      .evaluate((el) => Math.abs(el.clientWidth - el.parentElement.clientHeight * 0.24) < 1),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.workspace > .history-panel').waitFor();
  await click('.panel-heading button');
  assert(
    await page
      .locator('.screen video')
      .evaluate((v, t) => v.srcObject.getVideoTracks()[0] === t, beforeCall),
  );
  const active = current();
  const lastFrame = () =>
    active.history.findLast((f) => f.type === 'input.append').input.video_frames[0];
  const original = lastFrame();
  await camera.click();
  assert.equal(await beforeCall.evaluate((t) => t.readyState), 'ended');
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  assert(await page.locator('.screen').isHidden());
  const atCameraOff = active.history.length;
  await wait(
    () =>
      active.history.slice(atCameraOff).some((f) => f.type === 'input.append') &&
      lastFrame() !== original,
    'camera paused',
  );
  const blank = lastFrame();
  assert(
    await page.evaluate(async (jpeg) => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + jpeg;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0, 32, 32);
      return ctx.getImageData(0, 0, 32, 32).data.every((v, i) => i % 4 === 3 || v <= 1);
    }, blank),
  );
  const resumed = await openCamera();
  await wait(() => lastFrame() !== blank, 'camera resumed');
  assert.equal(current(), active);
  await page.keyboard.press('m');
  assert.equal(await page.getByLabel('静音').getAttribute('aria-pressed'), 'true');
  await click('.caption-toggle');
  await click('.end');
  assert.equal(await resumed.evaluate((t) => t.readyState), 'ended');
  assert.equal(await camera.getAttribute('aria-checked'), 'false');
  await click('.settings-trigger');
  await click('.reset-settings');
  assert(await bufferToggle.isChecked());
  assert.equal(await sheet.getByLabel('缓冲时长').inputValue(), '200');
  await page.keyboard.press('Escape');
  console.log('Judge passed');
  async function checkFruitBoard() {
    await page.waitForFunction(() => {
      const host = document.querySelector('.activity-host');
      const game = document.querySelector('.fruit-game');
      const canvas = document.querySelector('.fruit-field');
      const preview = document.querySelector('.fruit-view img');
      if (!host || !game || !canvas || !preview?.naturalWidth) return false;
      const height = host.parentElement.clientHeight;
      if (host.clientHeight !== height || game.clientHeight !== height) return false;
      if (canvas.clientHeight < height / 2 || canvas.clientWidth < game.clientWidth / 2) return false;
      const { width, height: h } = canvas;
      if (!width || !h || Math.abs(preview.naturalWidth / preview.naturalHeight - width / h) > 0.02)
        return false;
      const center = canvas.getContext('2d').getImageData(width / 2, h / 2, 1, 1).data;
      return center[0] + center[1] + center[2] > 0;
    });
  }
  await page.setViewportSize({ width: 2051, height: 890 });
  await scene('play-fruit');
  await start('zh', ['run']);
  await tool('run', { command: 'game slice 1' });
  await checkFruitBoard();
  await shot('fruit');
  await page.setViewportSize({ width: 1024, height: 720 });
  await checkFruitBoard();
  await shot('fruit-compact');
  await click('.end');
  await page.locator('.fruit-done').waitFor();
  console.log('Fruit passed');
  async function checkCoach(index, language) {
    const samples = page.locator('.activity-photos button');
    assert.deepEqual(await samples.allTextContents(), ['日光客厅', '居家书桌', '早餐桌', '家庭厨房']);
    await samples.nth(index).click();
    const expected = await samples
      .nth(index)
      .locator('img')
      .evaluate(async (img) => {
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d', { alpha: false }).drawImage(img, 0, 0);
        return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
      });
    // Chrome's fake microphone has silent intervals. Simulate a learner speaking
    // for the level meter during startup so the coach can accept a point call.
    const meter = await page.evaluateHandle(() => {
      const original = AnalyserNode.prototype.getFloatTimeDomainData;
      AnalyserNode.prototype.getFloatTimeDomainData = (samples) => samples.fill(0.08);
      return original;
    });
    try {
      await start('zh', ['point']);
      const [prefix, , task] = current().init.system.segments;
      const opening = current().history.find((f) => f.type === 'input.standalone_event');
      if (language === 'en') {
        assert.match(prefix.text, /^You are/);
        assert.match(task.text, /Mandarin tutor/);
        assert.match(task.text, /沙发。这张沙发是蓝色的。/);
        assert.doesNotMatch(
          task.text.replace('这张沙发是蓝色的', '').replaceAll('沙发', ''),
          /\p{Script=Han}/u,
        );
        assert.doesNotMatch(JSON.stringify(current().init.system.tools), /\p{Script=Han}/u);
        assert.match(opening.content, /Wait for the learner/);
      } else {
        assert.match(prefix.text, /^你处于/);
        assert.match(task.text, /看图学英语/);
        assert.match(task.text, /Sofa. This sofa is blue./);
        assert.match(opening.content, /只说开场白/);
      }
    } finally {
      await page.evaluate((original) => {
        AnalyserNode.prototype.getFloatTimeDomainData = original;
      }, meter);
      await meter.dispose();
    }
    const sent = current().history.find((f) => f.type === 'input.append').input.video_frames[0];
    assert(sent === expected, 'Coach should send the selected photo');
  }
  await scene('reading', 'en');
  await checkCoach(0, 'en');
  const result = await tool('point', { x: 350, y: 660, word: '沙发' });
  assert.match(result, /complete Mandarin sentence/);
  assert.doesNotMatch(result, /\p{Script=Han}/u);
  assert.equal(await page.locator('.word-mark').textContent(), '沙发');
  await page.locator('.word-mark').waitFor();
  await shot('coach-compact');
  await click('footer button:last-child');
  assert.equal(await page.locator('.word-mark').isVisible(), false);
  await click('.end');
  await page.setViewportSize({ width: 1280, height: 800 });
  await scene('reading');
  await checkCoach(1, 'zh');
  assert.match(await tool('point', { x: 350, y: 350, word: 'laptop' }), /已显示/);
  await page.locator('.word-mark').waitFor();
  await shot('coach');
  await click('.end');
  console.log('Both coaches passed');
  await scene('story');
  await start('zh', ['update_story', 'save_page', 'finish_story']);
  const box = await page.locator('.story-paper canvas').boundingBox();
  assert(box.width > 200 && box.height > 180);
  await page.mouse.move(box.x + 40, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 135, { steps: 12 });
  await page.mouse.up();
  const checkToolbar = async () =>
    assert(
      await page.locator('.story-top').evaluate((top) => {
        const boxes = [...top.children].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
        return boxes.every(
          (r, i) =>
            r.left >= 0 &&
            r.right <= innerWidth &&
            boxes
              .slice(i + 1)
              .every(
                (b) =>
                  r.right <= b.left + 1 ||
                  r.left >= b.right - 1 ||
                  r.bottom <= b.top + 1 ||
                  r.top >= b.bottom - 1,
              ),
        );
      }),
      'toolbar overlaps',
    );
  await checkToolbar();
  await shot('story');
  await tool('save_page', { text: '一间房子' });
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.waitForTimeout(300);
  await checkToolbar();
  await shot('story-compact');
  await click('.story-top .story-cta');
  await tool('finish_story', { title: '小屋', memory: '小屋回到了家。' });
  await page.getByText('保存绘本', { exact: true }).waitFor();
  assert.equal(current().init.voice, 'zh');
  assert.equal(current().init.system.tools, undefined);
  const download = page.waitForEvent('download');
  await page.getByText('保存绘本', { exact: true }).click();
  assert((await download).suggestedFilename().endsWith('.html'));
  for (const s of sessions.filter((s) => s.init?.fc_duplex && !s.init.system.tools))
    s.inputTimes.forEach((at, i, all) => {
      // Allow for browser message delivery jitter around the one-second pace.
      if (i) assert(at - all[i - 1] > 800, 'Narration input sent too fast');
    });
  console.log('Story narration and export passed');
  await page.goto(url);
  await shot('home-compact');
  // Narrow windows must keep the desktop carousel, side panel and accessible overflow.
  await page.setViewportSize({ width: 390, height: 640 });
  await page.locator('.scene-actions a').waitFor();
  assert(
    await page
      .locator('.shell')
      .evaluate(
        (el) =>
          el.clientWidth === 1024 &&
          el.clientHeight === 720 &&
          document.documentElement.scrollWidth >= 1024,
      ),
  );
  await page.locator('.scene-actions a').click();
  await page.locator('.primary').waitFor();
  await page.locator('.utilities button[aria-expanded]').first().click();
  await page.locator('.workspace > .history-panel').waitFor();
  await click('.history-panel .panel-heading button');
  await page.setViewportSize({ width: 1024, height: 720 });
  await scene('story');
  await start('zh', ['update_story', 'save_page', 'finish_story']);
  await checkToolbar();
  await shot('story-compact-fresh');
  await click('.end');
  await page.goto(url);
  await page.locator('.tile').first().waitFor();
  if ((await page.locator('html').getAttribute('lang')) === 'en') await click('.locale');
  for (const id of ['daily', 'answer', 'play-fruit', 'reading', 'story']) {
    await page.goto(url + '/#' + id);
    await page.locator('.primary').waitFor();
    await shot(id + '-intro-compact');
    await click('.settings-trigger');
    await sheet.waitFor();
    assert(await sheet.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1));
    assert(await bufferToggle.isChecked(), id);
    assert.equal(await sheet.getByLabel('缓冲时长').inputValue(), '200', id);
    assert.equal(
      await sheet.locator('.metrics-settings').count(),
      ['daily', 'answer'].includes(id) ? 1 : 0,
    );
    assert.equal(
      await sheet.locator('.mode-settings').count(),
      ['daily', 'answer'].includes(id) ? 1 : 0,
    );
    if (id === 'daily') await shot('settings-compact');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '对话', exact: true }).click();
    await page.locator('.workspace > .history-panel').waitFor();
    assert(
      await page
        .locator('main')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().right <=
            document.querySelector('.history-panel').getBoundingClientRect().left,
        ),
    );
    await click('.history-panel .panel-heading button');
    assert(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelector('footer').getBoundingClientRect().bottom <= innerHeight,
      ),
      id,
    );
  }
  await click('.locale');
  await page.locator('.call-language select').selectOption('en');
  await page.getByLabel('Call settings').click();
  const english = page.getByRole('dialog', { name: 'Call settings' });
  await page.keyboard.press('Escape');
  await scene('daily', 'en');
  await previewOn();
  await page.getByLabel('Call settings').click();
  await click('.mode-settings');
  await english.getByLabel('System prompt prefix').waitFor();
  assert.match(await english.locator('.current-mode').innerText(), /voice=en/);
  await shot('mode-en-compact');
  await english.getByRole('combobox', { name: 'Call mode', exact: true }).selectOption('plainVideo');
  assert.equal(
    await english.getByLabel('System prompt', { exact: true }).inputValue(),
    'Streaming Omni Conversation.',
  );
  assert.equal(await english.locator('textarea').count(), 1);
  await english.getByLabel('System prompt', { exact: true }).fill('A test system prompt');
  await english.getByRole('switch', { name: 'Adaptive slicing' }).click();
  await english.getByLabel('Maximum slices').selectOption('3');
  await page.keyboard.press('Escape');
  await click('.tools');
  await click('.primary');
  await page.locator('.caption-toggle').waitFor();
  await wait(() => current().history.some((f) => f.type === 'input.append'), 'ordinary video');
  assert.equal(current().init.fc_duplex, undefined);
  assert.equal(current().init.system_prompt, 'A test system prompt');
  assert(current().init.ref_audio_base64.length > 1000);
  assert.equal(current().init.config.strategy_hd_max_slice_nums, 3);
  const ordinary = current().history.find((f) => f.type === 'input.append').input;
  assert.equal(ordinary.max_slice_nums, undefined);
  assert.equal(Buffer.from(ordinary.audio, 'base64').length, 64000);
  if ((await page.locator('.caption-toggle').getAttribute('aria-pressed')) === 'false')
    await click('.caption-toggle');
  current().send({ type: 'response.output.delta', kind: 'text', text: 'Ordinary reply' });
  await page.getByText('Ordinary reply').waitFor();
  await click('.end');
  await previewOn();
  assert.equal(await page.locator('.tools').getAttribute('aria-pressed'), 'true');
  await click('.tools');
  await page.locator('.tools[aria-pressed=false]').waitFor();
  await sources.selectOption('file');
  await click('.settings-trigger');
  assert.equal(await english.locator('.video-picker input').count(), 1);
  assert.equal(await english.getByLabel('File audio').inputValue(), 'file');
  assert.equal(await english.getByLabel('Leading silence').inputValue(), '0');
  assert.equal(await english.getByLabel('Trailing silence').inputValue(), '2');
  await page.keyboard.press('Escape');
  const wav = Buffer.alloc(44 + 32000 * 3);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(i % 32 < 16 ? 256 : -256, i);
  await page
    .locator('.video-picker input')
    .setInputFiles({ name: 'test.wav', mimeType: 'audio/wav', buffer: wav });
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const real = devices.getUserMedia.bind(devices);
    devices.getUserMedia = (c) => {
      if (c.audio) throw Error('Unexpected microphone request');
      return real(c);
    };
  });
  await click('.primary');
  await page.locator('.caption-toggle').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Mute', exact: true }).count(), 0);
  await wait(
    () =>
      current().history.some(
        (f) => f.type === 'input.append' && Buffer.from(f.input.audio, 'base64').some((n) => n),
      ),
    'file audio',
  );
  assert(current().url.includes('mode=audio'));
  await click('.end');
  await previewOn();
  assert.equal(await page.locator('.tools').getAttribute('aria-pressed'), 'true');
  assert.equal(await sources.inputValue(), 'camera');
  assert.equal(await page.locator('.primary').innerText(), 'Start call');
  console.log('Ordinary duplex and file audio passed');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByLabel('Call settings').waitFor();
  assert.equal(await page.locator('.call-language select').inputValue(), 'en');
  await click('.settings-trigger');
  assert.equal(
    await english.getByRole('switch', { name: 'Developer options' }).getAttribute('aria-checked'),
    'true',
  );
  await click('.reset-settings');
  await page.keyboard.press('Escape');
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : getContext.call(this, kind, ...args);
    };
  });
  await page.goto(url + '/');
  await page.reload();
  await click('.tile[href="#daily"]');
  await previewOn();
  await click('.camera-switch');
  await page.waitForFunction(
    () => document.querySelector('.ribbon img[src="/idle.webp"]')?.naturalWidth > 0,
  );
  assert.equal(await orb.getAttribute('data-renderer'), 'webp');
  await shot('fallback');
  await page.evaluate(() => {
    localStorage.removeItem('duflex.media.v2');
    localStorage.setItem(
      'duflex.media.v1',
      JSON.stringify({ developer: true, buffer: false, delay: 300, screenWidth: 1280, jpeg: 88 }),
    );
  });
  await page.reload();
  await previewOn();
  await click('.settings-trigger');
  assert(await english.getByRole('switch', { name: 'Playback buffer' }).isChecked());
  assert.equal(await english.getByLabel('Buffer delay').inputValue(), '200');
  await english.getByRole('switch', { name: 'Playback buffer' }).click();
  await page.reload();
  await previewOn();
  await click('.settings-trigger');
  assert(!(await english.getByRole('switch', { name: 'Playback buffer' }).isChecked()));
  console.log('Legacy defaults migrated and an explicit override persisted');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
