import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { galleryDefaults } from './fixtures/gallery-defaults.mjs';

const origin = process.env.MOBILE_TEST_ORIGIN || 'http://127.0.0.1:9567';
const output = process.env.MOBILE_TEST_SCREENSHOTS;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/27.0.1 Mobile/15E148 Safari/604.1' });
  const errors = [], wire = [];
  page.on('pageerror', e => errors.push(e.stack));
  await page.route('**/api/settings-presets', route => route.fulfill({ json: {
    defaultPreset: 'mobile-test',
    presets: [{ id: 'mobile-test', label: 'Mobile test', toggles: { tools: true }, settings: { apiBase: origin, modelId: 'test' } }],
  } }));
  await page.route('**/api/demos/*/defaults', route => {
    const defaults = galleryDefaults();
    const preset = { system: defaults.system };
    return route.fulfill({ json: { ...defaults, uicard_presets: { uicard: preset } } });
  });
  await page.route('**/api/demos/_title', route => route.fulfill({ json: { title: 'Mobile test' } }));
  await page.route('**/api/demos/uicard/tools/execute', route => route.fulfill({
    json: { content: 'Card displayed.', card: route.request().postDataJSON().arguments.card },
  }));
  await page.route('**/v1/info', route => route.fulfill({ json: { models: [{ model: { input_modes: ['audio', 'omni'] } }], realtime_paths: { audio: '/v1/realtime?mode=audio', omni: '/v1/realtime?mode=omni' } } }));
  await page.route('**/v1/models', route => route.fulfill({ json: { object: 'list', data: [{ id: 'test' }] } }));
  await page.routeWebSocket(/\/v1\/realtime/, socket => {
    setTimeout(() => socket.send(JSON.stringify({ type: 'session.queue_done' })), 25);
    socket.onMessage(raw => {
      const event = JSON.parse(raw); wire.push(event);
      if (event.type === 'session.init') socket.send(JSON.stringify({ type: 'session.created', session_id: 'mobile-media-test' }));
      if (event.type === 'session.close') socket.send(JSON.stringify({ type: 'session.closed', reason: 'client_closed' }));
    });
  });
  await page.goto(`${origin}/mobile/`);
  await page.evaluate(async () => {
    const controllerModule = performance.getEntriesByType('resource')
      .find(entry => new URL(entry.name).pathname === '/shared/session/controller.ts');
    const { SessionController } = await import(controllerModule.name);
    const start = SessionController.prototype.start;
    SessionController.prototype.start = function (...args) { window.mobileController = this; return start.apply(this, args); };
    const updateSettings = SessionController.prototype.updateSettings;
    SessionController.prototype.updateSettings = function (...args) { window.previewController = this; return updateSettings.apply(this, args); };
    // A native portrait stream, independent of the CI machine's camera format.
    const canvas = document.createElement('canvas'); canvas.width = 360; canvas.height = 640;
    window.cameraCanvas = canvas;
    const draw = () => { const ctx = canvas.getContext('2d'); ctx.fillStyle = '#20b080'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#ff3050'; ctx.fillRect(0, 0, 30, 30); ctx.fillRect(canvas.width - 30, canvas.height - 30, 30, 30); ctx.fillStyle = window.cameraMarkerColor || '#3060f0'; ctx.beginPath(); ctx.arc(canvas.width / 2, canvas.height / 2, 60, 0, Math.PI * 2); ctx.fill(); };
    draw(); window.portraitTimer = setInterval(draw, 50);
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.mobileMicRequests = 0; window.mobileMicConstraints = []; window.mobileCameraConstraints = [];
    navigator.mediaDevices.getUserMedia = constraints => {
      if (constraints.video) { window.mobileCameraConstraints.push(constraints.video); return Promise.resolve(canvas.captureStream(20)); }
      window.mobileMicRequests++; window.mobileMicConstraints.push(constraints.audio);
      return getMedia(constraints);
    };
  });
  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  const compatibility = page.getByRole('switch', { name: '音频兼容模式', exact: true });
  assert.equal(await compatibility.count(), 0, 'The mobile page uses the desktop audio path');
  await page.getByRole('button', { name: '收起高级选项', exact: true }).click();
  await page.getByRole('switch', { name: '摄像头', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.side-camera video')?.videoWidth === 360);
  assert.equal(await page.evaluate(() => window.mobileCameraConstraints.at(-1).facingMode), 'environment', 'Mobile camera preview defaults to the rear camera');
  const flipCamera = page.getByRole('button', { name: '翻转摄像头（前置 / 后置）', exact: true });
  await flipCamera.click();
  await page.waitForFunction(() => window.mobileCameraConstraints.at(-1).facingMode === 'user');
  await page.waitForFunction(() => document.querySelector('.side-camera video')?.videoWidth === 360);
  await flipCamera.click();
  await page.waitForFunction(() => window.mobileCameraConstraints.at(-1).facingMode === 'environment');
  await page.waitForFunction(() => document.querySelector('.side-camera video')?.videoWidth === 360);
  await page.waitForFunction(() => window.previewController?.models.length && !window.previewController.modelLoading && window.previewController.latestSettings?.configReady);
  const camera = page.locator('.side-camera video');
  const checkCameraFit = async () => {
    await page.waitForFunction(() => {
      const video = document.querySelector('.side-camera video'), panel = video.closest('.video-panel');
      const v = video.getBoundingClientRect(), p = panel.getBoundingClientRect();
      return Math.abs(v.width - p.width) < 1 && Math.abs(v.height - p.height) < 1 && getComputedStyle(video).objectFit === 'contain';
    });
    const geometry = await camera.evaluate(video => {
      const v = video.getBoundingClientRect(), box = video.closest('.side-camera').getBoundingClientRect(), side = video.closest('.stage-side').getBoundingClientRect();
      return { centered: Math.abs(box.y + box.height / 2 - side.y - side.height / 2), width: v.width, height: v.height };
    });
    assert.ok(geometry.centered < 1, `Camera is vertically centered: ${JSON.stringify(geometry)}`);
    // Inspect the displayed pixels, not just the video element's rectangle:
    // a round calibration marker must remain round after source rotation.
    await camera.scrollIntoViewIfNeeded();
    await camera.evaluate(video => new Promise(resolve => {
      const timeout = setTimeout(resolve, 250);
      video.requestVideoFrameCallback(() => { clearTimeout(timeout); resolve(); });
    }));
    const display = page.locator('.side-camera .mobile-camera-preview');
    await display.waitFor();
    assert.equal(await camera.evaluate(video => getComputedStyle(video).opacity), '0', 'Native video layer cannot cover the canvas preview');
    const png = await display.screenshot();
    await writeFile('/tmp/minicpm-mobile-video-calibration.png', png);
    const pixels = await page.evaluate(async base64 => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const blue = [canvas.width, canvas.height, -1, -1], frame = [...blue], redCorners = [0, 0, 0, 0];
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 200 && g < 100 && b < 130) redCorners[(y >= canvas.height / 2 ? 2 : 0) + (x >= canvas.width / 2 ? 1 : 0)]++;
        const rect = b > 190 && r < 90 && g > 60 && g < 140 ? blue : g > 130 && r < 80 && b > 70 && b < 180 ? frame : null;
        if (rect) { rect[0] = Math.min(rect[0], x); rect[1] = Math.min(rect[1], y); rect[2] = Math.max(rect[2], x); rect[3] = Math.max(rect[3], y); }
      }
      return { blue, frame, redCorners, width: canvas.width, height: canvas.height };
    }, png.toString('base64'));
    const w = rect => rect[2] - rect[0] + 1, h = rect => rect[3] - rect[1] + 1;
    assert.ok(w(pixels.blue) > 10 && Math.abs(w(pixels.blue) / h(pixels.blue) - 1) < .08, `Displayed circle is not squeezed: ${JSON.stringify(pixels)}`);
    assert.ok(Math.abs(w(pixels.frame) - pixels.width) < 4 || Math.abs(h(pixels.frame) - pixels.height) < 4, 'Rendered frame fills at least one axis (no black bars on all four sides)');
    const mirrored = await camera.evaluate(video => video.style.transform === 'scaleX(-1)');
    for (const index of mirrored ? [1, 2] : [0, 3]) assert.ok(pixels.redCorners[index] > 5, 'Full source corners and the selected mirror direction are preserved');
  };
  await checkCameraFit();
  const before = await camera.boundingBox();
  const initialConversation = await page.locator('.stage-side').boundingBox();
  const initialCardHeight = (await page.locator('.stage-focus').boundingBox()).height;
  assert.ok(Math.abs(before.width / before.height - 9 / 16) < .02);
  const column = await page.locator('.stage-side').evaluate(el => {
    const video = el.querySelector('.side-camera').getBoundingClientRect(), text = el.querySelector('.transcript').getBoundingClientRect();
    return { right: video.right, textLeft: text.left, topDifference: Math.abs(video.top - text.top) };
  });
  assert.ok(column.textLeft >= column.right, 'Camera is left of the transcript');
  if (output) { await mkdir(output, { recursive: true }); await page.screenshot({ path: `${output}/camera-before.png` }); }
  await page.getByRole('button', { name: '开始对话', exact: true }).click();
  await page.waitForFunction(() => window.previewController?.snapshot().error || (window.mobileController?.snapshot().camera && window.mobileController?.input?.ctx?.state === 'running'));
  assert.equal(await page.evaluate(() => window.previewController.snapshot().error), '', 'Call starts without media/config errors');
  const audio = await page.evaluate(() => {
    const c = window.mobileController;
    return { shared: c.input.ctx === c.player.ctx, rate: c.input.ctx.sampleRate, microphoneRequests: window.mobileMicRequests };
  });
  assert.equal(audio.shared, false, 'Desktop capture has its own audio context');
  assert.equal(audio.rate, 16000, 'Desktop capture requests a 16 kHz context');
  assert.equal(audio.microphoneRequests, 1, 'The live capture opens the microphone once');
  assert.deepEqual(await page.evaluate(() => window.mobileMicConstraints[0]), { channelCount: 1 }, 'Omni uses the desktop microphone constraints');
  await page.waitForFunction(() => window.mobileController.snapshot().metrics.chunksSent >= 1);
  const input = wire.find(event => event.type === 'input.append');
  assert.ok(input, 'Captured audio reached the real WebSocket client');
  assert.equal(Buffer.from(input.input.audio_base64, 'base64').length, 16000 * 4, 'Wire audio remains one second at 16 kHz');
  console.log('Mobile live audio uses desktop microphone constraints and sends 16 kHz PCM.', audio);
  assert.equal(await page.evaluate(() => window.mobileCameraConstraints.at(-1).facingMode), 'environment', 'Live conversation keeps the rear camera');
  assert.equal(await page.locator('.stage-focus').isVisible(), true, 'Card waiting area remains visible during a video call');
  assert.equal(await page.locator('.stage-orb').isVisible(), true, 'Waiting content remains before the first card');
  const after = await camera.boundingBox();
  assert.ok(Math.abs(before.width - after.width) < 1 && Math.abs(before.height - after.height) < 1, 'Call start does not shrink or letterbox the camera box');
  for (const [width, height] of [[480, 640], [640, 480], [360, 640]]) {
    await page.evaluate(([w, h]) => { window.cameraCanvas.width = w; window.cameraCanvas.height = h; }, [width, height]);
    await page.waitForFunction(w => document.querySelector('.side-camera video').videoWidth === w, width);
    await checkCameraFit();
    if (output) await page.screenshot({ path: `${output}/camera-live-${width}x${height}.png` });
  }
  // Decoding must keep updating even though the native video layer is transparent.
  await page.evaluate(() => { window.cameraMarkerColor = '#f0c020'; });
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.mobile-camera-preview');
    const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
    return r > 200 && g > 150 && b < 80;
  });
  await page.evaluate(() => { window.cameraMarkerColor = '#3060f0'; });
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.mobile-camera-preview');
    return canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[2] > 200;
  });
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '左右翻转画面', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.mobile-camera-preview').style.transform === document.querySelector('.side-camera video').style.transform);
    await checkCameraFit();
  }
  await page.evaluate(() => window.mobileController.speech('手机对话排版测试。'.repeat(100), true));
  assert.ok(Math.abs((await page.locator('.stage-side').boundingBox()).height - initialConversation.height) < 1, 'Long conversation keeps the initial panel height');
  const transcript = page.locator('.stage-side .transcript-scroll');
  assert.ok(await transcript.evaluate(el => el.scrollHeight > el.clientHeight + 100), 'Long text scrolls inside the transcript');
  await transcript.evaluate(el => { el.scrollTop = 0; });
  await page.locator('.transcript-latest').waitFor();
  await page.evaluate(() => window.mobileController.speech('新的回答。'.repeat(40), true));
  assert.equal(await transcript.evaluate(el => el.scrollTop), 0, 'Reading older text is not interrupted by a new response');
  await page.getByRole('button', { name: '回到最新', exact: true }).click();
  await page.waitForFunction(() => { const el = document.querySelector('.stage-side .transcript-scroll'); return el.scrollHeight - el.clientHeight - el.scrollTop < 2; });
  await checkCameraFit();
  assert.deepEqual(await page.locator('.tl-speech').first().evaluate(el => { const css = getComputedStyle(el); return [css.fontSize, css.lineHeight]; }), ['13px', '19.5px']);
  const row = await page.locator('.main-live-controls').evaluate(el => {
    const selectors = ['.dock-group.left', '.start-button', '.dock-group.right'];
    return selectors.map(selector => { const r = el.querySelector(selector).getBoundingClientRect(); return r.y + r.height / 2; });
  });
  assert.ok(Math.max(...row) - Math.min(...row) < 3, 'Live controls stay in one row');
  for (const size of [{ width: 320, height: 640 }, { width: 430, height: 932 }]) {
    await page.setViewportSize(size);
    await checkCameraFit();
    const positions = await page.locator('.main-live-controls').evaluate(el => [...el.children].map(child => { const r = child.getBoundingClientRect(); return { center: r.y + r.height / 2, left: r.left, right: r.right }; }));
    assert.ok(Math.max(...positions.map(p => p.center)) - Math.min(...positions.map(p => p.center)) < 3, `One active control row at ${size.width}px`);
    assert.ok(positions.every(p => p.left >= 0 && p.right <= size.width), `Active controls fit ${size.width}px`);
    const start = await page.locator('.start-button').boundingBox();
    assert.ok(Math.abs(start.x + start.width / 2 - size.width / 2) < 1, 'Active start/stop button is centered');
    assert.equal(await page.getByRole('button', { name: '暂停（保留记忆）', exact: true }).isVisible(), true, 'Pause is directly visible');
    const controls = await page.locator('.main-live-controls button').evaluateAll(items => items.map(el => { const r = el.getBoundingClientRect(); return { x: r.x, right: r.right }; }).sort((a, b) => a.x - b.x));
    assert.ok(controls.every((r, i) => !i || r.x >= controls[i - 1].right - 1), `Buttons do not overlap at ${size.width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('.mobile-session-actions').count(), 0, 'No more-actions menu');
  await page.getByRole('button', { name: '暂停（保留记忆）', exact: true }).click();
  await page.waitForFunction(() => window.mobileController.snapshot().paused);
  await checkCameraFit();
  await page.getByRole('button', { name: '继续（模型记得之前的内容）', exact: true }).click();
  await page.evaluate(async () => {
    const c = window.mobileController;
    await c.scene.onToolCallDone({ tool_call_id: 'phone-card', call: { name: 'show_card', arguments: JSON.stringify({ card: { type: 'hint', title: '手机卡片', text: '留白和卡片切换测试' } }) } });
  });
  await page.locator('.uc-card-box').waitFor();
  await page.waitForTimeout(100);
  assert.equal((await page.locator('.stage-focus').boundingBox()).height, initialCardHeight, 'First card keeps the waiting area height');
  const margins = await page.locator('.card-area').evaluate(el => {
    const area = el.getBoundingClientRect(), card = el.querySelector('.uc-card-box').getBoundingClientRect(), title = el.querySelector('.uc-strip-title').getBoundingClientRect();
    return { top: card.top - area.top, left: title.left - area.left };
  });
  assert.ok(margins.top >= 12, `Card top spacing: ${JSON.stringify(margins)}`);
  assert.ok(margins.left >= 12, `Card switch inset: ${JSON.stringify(margins)}`);
  const labels = ['刚好五个字', '超过五个字的标题', '地图', '另一个很长的卡片名字', '🙂🙂🙂🙂🙂🙂', '最后一个卡片'];
  await page.evaluate(async labels => {
    for (const [index, title] of labels.entries()) await window.mobileController.scene.onToolCallDone({ tool_call_id: `phone-card-${index}`, call: { name: 'show_card', arguments: JSON.stringify({ card: { type: 'hint', title, text: '横向切换测试' } }) } });
  }, labels);
  const strip = page.locator('.uc-strip');
  const options = strip.locator('.uc-strip-options');
  assert.deepEqual(await strip.locator('.uc-chip').allTextContents(), ['手机卡片', ...labels.map(label => Array.from(label).length > 5 ? `${Array.from(label).slice(0, 5).join('')}…` : label)]);
  assert.deepEqual(await strip.locator('.uc-chip').evaluateAll(items => items.slice(1).map(el => el.title)), labels, 'Full card names remain available');
  const stripGeometry = await strip.evaluate(el => ({ overflow: el.querySelector('.uc-strip-options').scrollWidth > el.querySelector('.uc-strip-options').clientWidth, rows: [...el.querySelectorAll('.uc-strip-title, .uc-chip')].map(child => child.getBoundingClientRect().y + child.getBoundingClientRect().height / 2) }));
  assert.equal(stripGeometry.overflow, true, 'Only the card switch strip overflows horizontally');
  assert.ok(Math.max(...stripGeometry.rows) - Math.min(...stripGeometry.rows) < 2, 'All card tabs remain in one row');
  await strip.scrollIntoViewIfNeeded();
  const cardBeforeSwipe = await page.locator('.uc-card-box').boundingBox();
  const titleBeforeSwipe = await strip.locator('.uc-strip-title').boundingBox();
  const touch = await page.context().newCDPSession(page);
  const stripBox = await strip.boundingBox();
  const swipeY = stripBox.y + stripBox.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y: swipeY }] });
  for (let step = 1; step <= 6; step++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320 - step * 30, y: swipeY }] });
    await page.waitForTimeout(25);
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.querySelector('.uc-strip-options').scrollLeft > 50);
  assert.equal((await strip.locator('.uc-strip-title').boundingBox()).x, titleBeforeSwipe.x, 'Card switch title stays fixed while swiping');
  assert.ok(Math.abs((await page.locator('.uc-card-box').boundingBox()).x - cardBeforeSwipe.x) < 1, 'Swiping the tabs leaves the card itself stationary');
  assert.equal(await page.locator('.workspace-content').evaluate(el => el.scrollWidth <= innerWidth), true, 'Tabs do not widen the page');
  await strip.locator('.uc-chip').last().click();
  assert.equal(await strip.locator('.uc-chip').last().getAttribute('class'), 'uc-chip active', 'Scrolled card tabs remain selectable');
  for (const size of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size);
    await options.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const geometry = await strip.evaluate(el => {
      const area = el.closest('.stage-focus').getBoundingClientRect(), title = el.querySelector('.uc-strip-title').getBoundingClientRect(), last = el.querySelector('.uc-chip:last-child').getBoundingClientRect(), options = el.querySelector('.uc-strip-options');
      return { height: area.height, left: title.left - area.left, right: area.right - options.getBoundingClientRect().right, lastRight: area.right - last.right, overflow: options.scrollWidth > options.clientWidth, stripBottom: el.getBoundingClientRect().bottom, areaBottom: area.bottom };
    });
    assert.ok(Math.abs(geometry.height - Math.max(320, size.height * .32)) < 1, 'Multiple cards keep the fixed area height at every viewport');
    assert.ok(Math.abs(geometry.left - geometry.right) < 1, `Equal left and right card tab insets: ${JSON.stringify(geometry)}`);
    if (geometry.overflow) assert.ok(Math.abs(geometry.left - geometry.lastRight) < 1, 'The final tab stops at the matching right inset');
    assert.ok(geometry.stripBottom <= geometry.areaBottom, 'Card switch bar fits inside the fixed card area');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  if (output) await page.screenshot({ path: `${output}/camera-live-card.png` });
  await page.getByRole('button', { name: '结束对话', exact: true }).click();
  await page.waitForFunction(() => !window.mobileController.busy);
  assert.equal(await page.locator('.dock-group.right button').count(), 0, 'Session controls disappear after ending');
  await page.getByRole('switch', { name: '摄像头', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.stage-side').classList.contains('with-camera'));
  const audioOnlyHeight = (await page.locator('.stage-side').boundingBox()).height;
  await page.evaluate(() => window.previewController.speech('纯语音长对话。'.repeat(100), true));
  assert.equal((await page.locator('.stage-side').boundingBox()).height, audioOnlyHeight, 'Audio-only conversation height also stays fixed');
  assert.ok(await transcript.evaluate(el => el.scrollHeight > el.clientHeight), 'Audio-only text scrolls inside the transcript');
  await page.getByRole('button', { name: '展开导航', exact: true }).click();
  await page.locator('.mobile-navigation .session-item').first().click();
  await page.locator('.archive-note').waitFor();
  assert.deepEqual(await page.locator('.uc-strip .uc-chip').allTextContents(), ['手机卡片', ...labels.map(label => Array.from(label).length > 5 ? `${Array.from(label).slice(0, 5).join('')}…` : label)], 'Historical cards use the same compact mobile names');
  assert.ok(await page.locator('.uc-strip-options').evaluate(el => el.scrollWidth > el.clientWidth), 'Historical card options also scroll independently');
  assert.ok(await page.locator('.stage-side .transcript-scroll').evaluate(el => el.scrollHeight > el.clientHeight), 'Historical conversation scrolls inside its panel');
  const archiveHeight = (await page.locator('.stage-side').boundingBox()).height;
  await page.getByRole('button', { name: 'Unit', exact: true }).click();
  assert.equal((await page.locator('.stage-side').boundingBox()).height, archiveHeight, 'Switching conversation views keeps the panel height');
  // Explicit native capture still borrows the playback context with the ordinary protocol.
  const micRequests = await page.evaluate(() => window.mobileMicRequests);
  await page.evaluate(async () => {
    const { SessionController } = await import('/shared/session/controller.ts');
    const { defaultsFor } = await import('/shared/session/options.ts');
    const controller = new SessionController({ id: 'audio-duplex', protocol: 'ordinary' }, { native: true });
    controller.requireModel = () => {};
    window.ordinaryMobile = controller;
    await controller.start({ ...defaultsFor('audio-duplex'), apiBase: `${location.origin}/e/test`, modelId: 'test', configReady: true, iosAudioCompatibility: false, recordSession: false }, null);
  });
  await page.waitForFunction(() => window.ordinaryMobile.input?.ctx?.state === 'running');
  const ordinary = await page.evaluate(() => {
    const controller = window.ordinaryMobile;
    return { shared: controller.input.ctx === controller.ordinary.audioPlayer.ctx, microphoneRequests: window.mobileMicRequests };
  });
  assert.equal(ordinary.shared, true);
  assert.equal(ordinary.microphoneRequests - micRequests, 1);
  assert.notEqual(await page.evaluate(() => window.mobileMicConstraints.at(-1).echoCancellation), false, 'Turning compatibility off restores the standard microphone constraints');
  await page.evaluate(() => window.ordinaryMobile.dispose());
  await page.evaluate(() => clearInterval(window.portraitTimer));
  assert.deepEqual(errors, []);
  console.log('Fixed conversation height and follow scrolling, five-character single-row card tabs and touch scrolling, camera, desktop audio and controls passed.', audio);
} finally { await browser.close(); }
