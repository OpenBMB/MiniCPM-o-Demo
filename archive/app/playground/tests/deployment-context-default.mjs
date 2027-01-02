import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const results = [];
try {
  for (const [origin, expected] of [
    [process.env.CONTEXT_BASIC_ORIGIN || 'http://127.0.0.1:18431', 'basic'],
    [process.env.CONTEXT_OFF_ORIGIN || 'http://127.0.0.1:18432', 'off'],
  ]) {
    const context = await browser.newContext(),
      page = await context.newPage();
    let closed = false;
    await page.routeWebSocket(/\/v1\/realtime/, (ws) => {
      setTimeout(() => {
        if (!closed) ws.send(JSON.stringify({ type: 'session.queue_done' }));
      }, 30);
      ws.onMessage((data) => {
        const frame = JSON.parse(String(data));
        if (frame.type === 'session.close') {
          closed = true;
          ws.close();
        } else if (frame.type === 'session.init')
          ws.send(JSON.stringify({ type: 'session.created', session_id: 'context-default-test' }));
      });
    });
    await page.goto(origin);
    const rows = await page.evaluate(async () => {
      const { SessionController } = await import('/shared/session/controller.ts');
      const { defaultsFor } = await import('/shared/session/options.ts');
      const ac = new AudioContext({ sampleRate: 16000 }),
        original = navigator.mediaDevices.getUserMedia,
        canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const repaint = setInterval(() => canvas.getContext('2d').fillRect(0, 0, 640, 480), 33);
      navigator.mediaDevices.getUserMedia = async (o) =>
        o.video ? canvas.captureStream(30) : ac.createMediaStreamDestination().stream;
      const rows = [];
      try {
        for (const tools of [false, true])
          for (const video of [false, true]) {
            const id = tools ? 'uicard' : video ? 'video-duplex' : 'audio-duplex',
              key = tools ? (video ? 'toolsVideo' : 'tools') : video ? 'plainVideo' : 'plain';
            const settings = {
              ...defaultsFor(id),
              apiBase: location.origin + '/e/test',
              modelId: 'test',
              fcVideo: video,
              recordSession: false,
              segmentsJson: JSON.stringify([{ kind: 'text', text: 'deployment defaults test' }]),
            };
            const controller = new SessionController({
              id,
              protocol: tools ? 'fc' : 'ordinary',
              video: !tools && video,
            });
            controller.requireModel = () => {};
            controller.requestPermissions = () => {};
            controller.sceneSetup = async () => {};
            const element = video ? document.createElement('video') : null;
            if (element) {
              element.muted = true;
              document.body.append(element);
            }
            try {
              await controller.start(settings, element);
              const deadline = Date.now() + 8000;
              while (!controller.protocolEvents.some((e) => e.event.type === 'input.append')) {
                if (controller.snapshot().error) throw Error(controller.snapshot().error);
                if (Date.now() > deadline) throw Error('input timeout ' + key);
                await new Promise((r) => setTimeout(r, 30));
              }
              rows.push({
                mode: key,
                bootstrap: defaultsFor(id).slidingWindowMode,
                init: controller.protocolEvents.find((e) => e.event.type === 'session.init').event
                  .payload,
              });
            } finally {
              await controller.stop();
              controller.dispose();
              element?.remove();
            }
          }
      } finally {
        clearInterval(repaint);
        navigator.mediaDevices.getUserMedia = original;
        await ac.close();
      }
      return rows;
    });
    for (const r of rows) {
      assert.equal(r.bootstrap, expected);
      assert.equal('config' in r.init, false);
      assert.equal('client_settings' in r.init, false);
      assert.equal('sliding_window_mode' in r.init, false);
      assert.equal('basic_window_high_tokens' in r.init, false);
      assert.equal('context_max_units' in r.init, false);
    }
    results.push({
      origin,
      expected,
      actual_session_init: rows,
    });
    await context.close();
  }
  const receipt = {
    passed: true,
    scope:
      'Two build environments; eight real SessionController session.init paths with mocked websocket/model and synthetic media. No live inference.',
    results,
  };
  if (process.env.CONTEXT_DEFAULT_RECEIPT)
    await fs.writeFile(
      process.env.CONTEXT_DEFAULT_RECEIPT,
      JSON.stringify(receipt, null, 2) + '\n',
    );
  console.log(JSON.stringify(receipt));
} finally {
  await browser.close();
}
