import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage();
  await page.goto(process.env.CONTEXT_OFF_ORIGIN || 'http://127.0.0.1:18432');
  const result = await page.evaluate(
    async (sourceRoot) => {
      const { AudioPlayer } = await import('/@fs' + sourceRoot + 'shared/core/audio-player.js');
      const { NetworkTrace } = await import('/@fs' + sourceRoot + 'shared/core/network-trace.js');
      const trace = new NetworkTrace();
      const player = new AudioPlayer({ trace, getPlaybackDelayMs: () => 0 });
      const pairs = [];
      const record = trace.record.bind(trace);
      trace.record = (event, fields, ...rest) => {
        const before = performance.now();
        const current = player.ctx?.currentTime;
        const row = record(event, fields, ...rest);
        const after = performance.now();
        if (['playback_scheduled', 'rendered_recording_started'].includes(event))
          pairs.push({
            event,
            ctx_s: fields.ctx_s,
            observed_ctx_s: current,
            mono_ns: row.mono_ns,
            before_ms: before,
            after_ms: after,
            start_ctx_s: fields.start_ctx_s,
          });
        return row;
      };
      player.init();
      await player.ctx.resume();
      await player.startRenderedRecording();
      player.beginTurn();
      const samples = Float32Array.from(
        { length: 6000 },
        (_, i) => 0.1 * Math.sin((2 * Math.PI * 440 * i) / 24000),
      );
      const bytes = new Uint8Array(samples.buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const pcm = btoa(binary);
      for (let i = 0; i < 3; i++)
        player.playChunk(pcm, performance.now(), {
          localFrameSeq: i + 1,
          frameType: 'response.spoken.delta',
        });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const blob = await player.stopRenderedRecording();
      player.stop();
      await player.ctx.close();
      trace.stop();
      return { pairs, recording_bytes: blob.size, events: trace.export().events };
    },
    new URL('../../', import.meta.url).pathname,
  );
  assert.equal(result.pairs.length, 4);
  assert.ok(result.recording_bytes > 0);
  for (const pair of result.pairs) {
    assert.equal(typeof pair.ctx_s, 'number');
    assert.ok(Math.abs(pair.ctx_s - pair.observed_ctx_s) <= 0.01);
    assert.ok(pair.mono_ns / 1e6 >= pair.before_ms - 0.001);
    assert.ok(pair.mono_ns / 1e6 <= pair.after_ms + 0.001);
  }
  const scheduled = result.pairs.filter((p) => p.event === 'playback_scheduled');
  assert.ok(
    scheduled[2].start_ctx_s - scheduled[2].ctx_s > 0.4,
    'queued playback start must be distinct from sampled currentTime',
  );
  const receipt = {
    passed: true,
    scope:
      'Real Chromium AudioContext/MediaRecorder, three queued audio chunks; ctx_s sampled synchronously immediately before NetworkTrace monotonic timestamp; no inference or long-duration drift validation.',
    ...result,
  };
  if (process.env.AUDIO_ANCHOR_RECEIPT)
    await fs.writeFile(process.env.AUDIO_ANCHOR_RECEIPT, JSON.stringify(receipt, null, 2) + '\n');
  console.log(
    JSON.stringify({ passed: true, pairs: result.pairs, recording_bytes: result.recording_bytes }),
  );
} finally {
  await browser.close();
}
