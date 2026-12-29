import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const origin = process.env.SCREEN_AUDIO_TEST_ORIGIN || 'http://127.0.0.1:9549';
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.text().startsWith('CASE')) console.log(msg.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  // Exercise both real clients/controllers without connecting to a deployed model.
  const wire = [];
  await page.routeWebSocket(/\/v1\/realtime/, (ws) => {
    setTimeout(() => ws.send(JSON.stringify({ type: 'session.queue_done' })), 30);
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data));
      wire.push(frame);
      if (frame.type === 'session.init')
        console.log('Mock session initialized:', !!frame.payload.fc_duplex);
      if (frame.type === 'session.init')
        ws.send(JSON.stringify({ type: 'session.created', session_id: 'video-test' }));
    });
  });
  await page.goto(origin);
  const results = await page.evaluate(async () => {
    const { SessionController } = await import('/shared/session/controller.ts');
    const { defaultsFor } = await import('/shared/session/options.ts');
    const share = await import('/shared/media/screen-share.ts');
    const audioCtx = new AudioContext({ sampleRate: 16000 });
    const originalMedia = navigator.mediaDevices.getUserMedia;
    const originalDisplay = navigator.mediaDevices.getDisplayMedia;
    const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const encoded = new Map();
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      const dataUrl = originalToDataURL.apply(this, args);
      encoded.set(dataUrl.split(',')[1], args);
      return dataUrl;
    };
    const canvas = document.createElement('canvas');
    const draw = (width, height) => {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(40, 40, width - 80, height - 80);
    };
    draw(1000, 700);
    const repaint = setInterval(() => {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(40, 40, canvas.width - 80, canvas.height - 80);
    }, 33);
    const constraints = [];
    navigator.mediaDevices.getUserMedia = async (options) => {
      constraints.push(options);
      return options.video
        ? canvas.captureStream(30)
        : audioCtx.createMediaStreamDestination().stream;
    };
    navigator.mediaDevices.getDisplayMedia = async () => canvas.captureStream(30);
    await share.startScreenShare();
    const inspect = async (frame) => {
      const signature = atob(frame.slice(0, 12));
      const encoding = signature.startsWith('\x89PNG\r\n\x1a\n') ? 'png'
        : signature.startsWith('\xff\xd8\xff') ? 'jpeg'
        : 'unknown';
      const bitmap = await createImageBitmap(new Blob(
        [Uint8Array.from(atob(frame), (byte) => byte.charCodeAt(0))],
        { type: `image/${encoding}` },
      ));
      const c = document.createElement('canvas');
      c.width = bitmap.width;
      c.height = bitmap.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const corners = [
        [8, 8],
        [c.width - 9, 8],
        [8, c.height - 9],
        [c.width - 9, c.height - 9],
      ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3));
      bitmap.close();
      return { width: c.width, height: c.height, corners, encoding, encodeArgs: encoded.get(frame) };
    };
    const results = [];
    for (const protocol of ['ordinary', 'fc']) {
      for (const source of ['screen', 'camera']) {
        for (const slices of [1, 2, 4]) {
          draw(1000, 700);
          encoded.clear();
          console.log('CASE', protocol, source, slices);
          const controller = new SessionController({
            id: protocol === 'ordinary' ? 'video-duplex' : 'uicard',
            protocol,
            video: protocol === 'ordinary',
          });
          // Keep local scene/catalog setup out of this media/protocol integration test.
          controller.requireModel = () => {};
          controller.requestPermissions = () => {};
          controller.sceneSetup = async () => {};
          const videoFrameEncoding = slices === 2 ? 'png' : 'jpeg';
          const jpegQuality = slices === 1 ? 0.35 : 0.94;
          const settings = {
            ...defaultsFor('video-duplex'),
            apiBase: `${location.origin}/e/test`,
            modelId: 'test',
            fcVideo: true,
            videoSource: source,
            maxSliceNums: slices,
            highQualityVideo: slices === 4,
            videoFrameEncoding,
            jpegQuality,
            recordSession: false,
            mirror: false,
            segmentsJson: JSON.stringify([{ kind: 'text', text: 'video test' }]),
          };
          const video = document.createElement('video');
          video.muted = true;
          document.body.append(video);
          const waitFrame = async (after = 0) => {
            const deadline = performance.now() + 6000;
            while (performance.now() < deadline) {
              const sent = controller.protocolEvents.filter((e) => e.event.type === 'input.append');
              if (sent.length > after) return sent.at(-1).event.input;
              if (controller.snapshot().error) throw new Error(controller.snapshot().error);
              await new Promise((resolve) => setTimeout(resolve, 30));
            }
            throw new Error(`Frame timeout: ${protocol}/${source}/${slices}`);
          };
          try {
            await Promise.race([
              controller.start(settings, video),
              new Promise((_, reject) =>
                setTimeout(
                  () =>
                    reject(new Error('Start timeout: ' + JSON.stringify(controller.snapshot()))),
                  8000,
                ),
              ),
            ]);
            const input = await waitFrame();
            const init = controller.protocolEvents.find(
              (e) => e.event.type === 'session.init',
            )?.event;
            const first = await inspect(input.video_frames[0]);
            let resized;
            if (slices === 4) {
              draw(700, 1000);
              const count = controller.protocolEvents.filter(
                (e) => e.event.type === 'input.append',
              ).length;
              // Allow the capture stream to publish a frame at its new dimensions.
              const next = await waitFrame(count + 1);
              resized = await inspect(next.video_frames[0]);
            }
            results.push({
              protocol,
              source,
              slices,
              videoFrameEncoding,
              jpegQuality,
              actualSlices: init?.payload.max_slice_nums,
              first,
              resized,
            });
          } finally {
            controller.stop();
            video.remove();
          }
        }
      }
    }
    share.stopScreenShare();
    clearInterval(repaint);
    await audioCtx.close();
    navigator.mediaDevices.getUserMedia = originalMedia;
    navigator.mediaDevices.getDisplayMedia = originalDisplay;
    HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
    return { results, constraints };
  });
  for (const row of results.results) {
    assert.equal(row.actualSlices, row.slices);
    assert.equal(row.first.encoding, row.videoFrameEncoding);
    const expectedArgs = row.videoFrameEncoding === 'jpeg'
      ? ['image/jpeg', row.jpegQuality]
      : ['image/png'];
    assert.deepEqual(row.first.encodeArgs, expectedArgs);
    assert.deepEqual([row.first.width, row.first.height], [1000, 700]);
    for (const rgb of row.first.corners) assert.ok(rgb[1] > 230 && rgb[0] < 25 && rgb[2] < 25);
    if (row.resized) {
      assert.equal(row.resized.encoding, row.videoFrameEncoding);
      assert.deepEqual([row.resized.width, row.resized.height], [700, 1000]);
      for (const rgb of row.resized.corners) assert.ok(rgb[1] > 230 && rgb[0] < 25 && rgb[2] < 25);
    }
  }
  for (const request of results.constraints.filter((c) => c.video)) {
    assert.equal(request.video.width, undefined);
    assert.equal(request.video.height, undefined);
    assert.equal(request.video.aspectRatio, undefined);
  }
  const inputs = wire.filter((f) => f.type === 'input.append');
  assert.ok(inputs.length >= 12);
  for (const frame of inputs) {
    assert.equal('max_slice_nums' in frame.input, false);
    assert.equal('sample_rate' in frame.input, false);
  }
  const inits = wire.filter((f) => f.type === 'session.init');
  for (const init of inits) {
    assert.equal('config' in init.payload, false);
    assert.equal('client_settings' in init.payload, false);
  }
  const ordinaryInits = wire.filter((f) => f.type === 'session.init' && !f.payload.fc_duplex);
  assert.deepEqual(
    ordinaryInits.map((f) => f.payload.max_slice_nums),
    [1, 2, 4, 1, 2, 4],
  );
  console.log(
    `Native dimensions and intact corners passed for ${results.results.length} combinations.`,
  );
  console.log(`Both controllers: ${inputs.length} video inputs verified on WebSocket wire.`);

  // Real UI: default, draft/confirm, and common setting across tool modes.
  await page.reload();
  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  const select = page.getByRole('combobox', { name: '最大切片数', exact: true });
  const encoding = page.getByRole('combobox', { name: '发送帧编码', exact: true });
  const quality = page.getByRole('slider', { name: 'JPEG 质量', exact: true });
  const cadence = page.getByRole('switch', { name: '会话时序看板', exact: true });
  await select.waitFor();
  assert.equal(await cadence.getAttribute('aria-checked'), 'true');
  assert.equal(await select.inputValue(), '2');
  assert.equal(await encoding.inputValue(), 'jpeg');
  assert.equal(await quality.inputValue(), '1');
  await quality.focus();
  await quality.press('ArrowLeft');
  assert.equal(await quality.inputValue(), '0.99');
  await encoding.selectOption('png');
  await quality.waitFor({ state: 'hidden' });
  assert.deepEqual(await select.locator('option').allTextContents(), [
    '1', '2', '3', '4',
  ]);
  await select.selectOption('4');
  await page.getByRole('button', { name: '确认', exact: true }).click();
  await page.getByRole('button', { name: '收起高级选项', exact: true }).click();
  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  assert.equal(await select.inputValue(), '4');
  await page.getByRole('switch', { name: '较高清', exact: true }).click();
  assert.equal(await encoding.inputValue(), 'png');
  await encoding.selectOption('jpeg');
  assert.equal(await quality.inputValue(), '0.99');
  await encoding.selectOption('png');
  await page.getByRole('switch', { name: '最高清', exact: true }).click();
  assert.equal(await encoding.inputValue(), 'png');
  await page.getByRole('button', { name: /^卡片制作/ }).click();
  await select.waitFor();
  assert.equal(await select.inputValue(), '4');
  assert.equal(await encoding.inputValue(), 'png');
  assert.equal(await page.locator('.video-size').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Advanced setting default/options/confirmation and no resolution picker: passed.');
} finally {
  await browser.close();
}
