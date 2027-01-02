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
  page.on('pageerror', (error) => errors.push(error.message));
  const wire = [];
  let initRejection = null;
  await page.routeWebSocket(/\/v1\/realtime/, (ws) => {
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data));
      wire.push(frame);
      if (frame.type === 'session.close') {
        ws.close();
        return;
      }
      if (frame.type === 'session.init')
        ws.send(
          JSON.stringify(initRejection || { type: 'session.created', session_id: 'public-api-test' }),
        );
    });
  });
  await page.goto(origin);

  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  const panel = page.getByRole('complementary', { name: '高级选项', exact: true });
  for (const label of ['滑窗设置', 'Budget', 'Listen / Speak 判定', '发送上下文与滑窗参数'])
    assert.equal(await panel.getByText(label, { exact: true }).count(), 0, `retired UI: ${label}`);

  const protocol = await page.evaluate(async () => {
    const { realtimeUrl } = await import('/shared/session/urls.ts');
    const { normalizeMaxSliceNums, ordinaryPayload, defaultsFor } = await import(
      '/shared/session/options.ts'
    );
    const base = realtimeUrl('https://api.modelbest.cn', 'MiniCPM-o-5.5', 'audio');
    const endpoint = realtimeUrl(
      'https://api.modelbest.cn/e/test?ref_audio_lang=en&client_id=bad&trace_id=bad&mode=video',
      'MiniCPM-o-5.5',
      'omni',
    );
    const invalid = [];
    for (const run of [
      () => realtimeUrl('https://api.modelbest.cn', '', 'audio'),
      () => realtimeUrl('https://api.modelbest.cn', 'MiniCPM-o-5.5', 'video'),
    ]) {
      try {
        run();
      } catch (error) {
        invalid.push(error instanceof Error ? error.message : String(error));
      }
    }
    return {
      base,
      endpoint,
      invalid,
      normalized: [0, 1, 2, 2.6, 4, 9, null, undefined, '', 'x'].map(normalizeMaxSliceNums),
      audio: ordinaryPayload(defaultsFor('audio-duplex'), false),
      video: ordinaryPayload(defaultsFor('video-duplex'), true),
    };
  });

  assert.equal(
    protocol.base,
    'wss://api.modelbest.cn/v1/realtime?model=MiniCPM-o-5.5&mode=audio',
  );
  assert.equal(
    protocol.endpoint,
    'wss://api.modelbest.cn/e/test/v1/realtime?model=MiniCPM-o-5.5&mode=omni&ref_audio_lang=en',
  );
  assert.deepEqual([...new URL(protocol.endpoint).searchParams.keys()].sort(), [
    'mode',
    'model',
    'ref_audio_lang',
  ]);
  assert.equal(protocol.invalid.length, 2);
  assert.deepEqual(protocol.normalized, [1, 1, 2, 3, 4, 4, 2, 2, 2, 2]);
  assert.deepEqual(Object.keys(protocol.audio).sort(), ['fc_duplex', 'use_tts']);
  assert.deepEqual(Object.keys(protocol.video).sort(), ['fc_duplex', 'max_slice_nums', 'use_tts']);
  assert.equal(protocol.audio.fc_duplex, false);
  assert.equal(protocol.video.max_slice_nums, 2);

  const rows = await page.evaluate(async () => {
    const { SessionController } = await import('/shared/session/controller.ts');
    const { defaultsFor } = await import('/shared/session/options.ts');
    const audioContext = new AudioContext({ sampleRate: 16000 });
    const original = navigator.mediaDevices.getUserMedia;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const repaint = setInterval(() => canvas.getContext('2d').fillRect(0, 0, 640, 480), 33);
    navigator.mediaDevices.getUserMedia = async (options) =>
      options.video ? canvas.captureStream(30) : audioContext.createMediaStreamDestination().stream;
    const rows = [];
    try {
      for (const requestedMaxSlice of [1, 2, 3, 9])
        for (const tools of [false, true])
          for (const video of [false, true]) {
            const id = tools ? 'uicard' : video ? 'video-duplex' : 'audio-duplex';
            const key = tools
              ? video
                ? 'toolsVideo'
                : 'tools'
              : video
                ? 'plainVideo'
                : 'plain';
            const settings = {
              ...defaultsFor(id),
              apiBase: `${location.origin}/e/test`,
              modelId: 'MiniCPM-o-5.5',
              fcVideo: video,
              maxSliceNums: requestedMaxSlice,
              recordSession: false,
              segmentsJson: JSON.stringify([{ kind: 'text', text: 'public api test' }]),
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
                if (controller.snapshot().error) throw new Error(controller.snapshot().error);
                if (Date.now() > deadline) throw new Error(`Input timeout: ${key}`);
                await new Promise((resolve) => setTimeout(resolve, 30));
              }
              rows.push({
                key,
                tools,
                video,
                requestedMaxSlice,
                init: controller.protocolEvents.find((e) => e.event.type === 'session.init').event
                  .payload,
                input: controller.protocolEvents.find((e) => e.event.type === 'input.append').event
                  .input,
              });
            } finally {
              await controller.stop();
              controller.dispose();
              element?.remove();
            }
          }
    } finally {
      navigator.mediaDevices.getUserMedia = original;
      clearInterval(repaint);
      await audioContext.close();
    }
    return rows;
  });

  for (const row of rows) {
    const forbidden = [
      'config',
      'client_settings',
      'protocol_version',
      'sliding_window_mode',
      'basic_window_high_tokens',
      'basic_window_low_tokens',
      'context_max_units',
      'text_sink',
      'text_sliding_window',
      'max_kv_tokens',
    ];
    for (const field of forbidden)
      assert.equal(Object.hasOwn(row.init, field), false, `${row.key}: ${field}`);
    assert.deepEqual(
      Object.keys(row.init).sort(),
      (row.tools
        ? ['fc_duplex', 'generate_audio', 'system', ...(row.video ? ['max_slice_nums'] : [])]
        : ['fc_duplex', 'system_prompt', 'use_tts', ...(row.video ? ['max_slice_nums'] : [])]
      ).sort(),
      `${row.key} session.init keys`,
    );
    assert.equal(row.init.fc_duplex, row.tools);
    if (row.video)
      assert.equal(
        row.init.max_slice_nums,
        Math.min(4, Math.max(1, Math.round(row.requestedMaxSlice))),
        `${row.key} max_slice_nums`,
      );
    else assert.equal(Object.hasOwn(row.init, 'max_slice_nums'), false);

    const allowedInput = row.tools
      ? ['audio_base64', 'input_id', ...(row.video ? ['video_frames'] : [])]
      : ['audio', 'input_id', ...(row.video ? ['video_frames'] : [])];
    assert.deepEqual(Object.keys(row.input).sort(), allowedInput.sort(), `${row.key} input keys`);
    if (row.video) assert.equal(row.input.video_frames.length, 1);
    else assert.equal(Object.hasOwn(row.input, 'video_frames'), false);
  }
  assert.equal(wire.filter((e) => e.type === 'session.init').length, 16);
  assert.equal(wire.filter((e) => e.type === 'input.append').length > 0, true);
  const closes = wire.filter((e) => e.type === 'session.close');
  assert.equal(closes.length, 16);
  for (const close of closes) assert.deepEqual(Object.keys(close), ['type']);

  // Reproduce a backend schema rejection before media starts and retain its cause.
  for (const diagnostic of [{ message: 'max_kv_tokens: Extra inputs are not permitted' }, null]) {
    initRejection = {
      type: 'session.closed',
      reason: 'backend_error',
      ...(diagnostic ? { diagnostic } : {}),
    };
    const failure = await page.evaluate(async () => {
      const { SessionController } = await import('/shared/session/controller.ts');
      const { defaultsFor } = await import('/shared/session/options.ts');
      const controller = new SessionController({ id: 'audio-duplex', protocol: 'ordinary' });
      controller.requireModel = () => {};
      controller.requestPermissions = () => {};
      try {
        await controller.start({
          ...defaultsFor('audio-duplex'),
          apiBase: `${location.origin}/e/test`,
          modelId: 'MiniCPM-o-5.5',
          recordSession: false,
        });
        return {
          error: controller.snapshot().error,
          closed: controller.protocolEvents.find((e) => e.event.type === 'session.closed')?.event,
        };
      } finally {
        controller.stop();
      }
    });
    assert.equal(
      failure.error,
      `Session closed before ready: backend_error${diagnostic ? `: ${diagnostic.message}` : ''}`,
    );
    assert.deepEqual(failure.closed, initRejection);
  }
  console.log('Backend initialization errors retain diagnostics and protocol events: passed.');
  assert.deepEqual(errors, []);
  console.log(
    '16 real controller/WebSocket sessions: public URL, init, input and close payloads passed.',
  );
} finally {
  await browser.close();
}
