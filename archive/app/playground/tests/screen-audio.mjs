import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = process.env.SCREEN_AUDIO_TEST_ORIGIN || 'http://127.0.0.1:9539';
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin);
  const results = await page.evaluate(async () => {
    const share = await import('/shared/media/screen-share.ts');
    const { OrdinaryLive } = await import('/shared/media/ordinary.ts');
    const { SessionController } = await import('/shared/session/controller.ts');
    const ctx = new AudioContext({ sampleRate: 16000 });
    const tone = (frequency, amplitude) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = amplitude;
      const dest = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(dest);
      osc.start();
      return dest.stream;
    };
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const paint = canvas.getContext('2d');
    const repaint = setInterval(() => paint.fillRect(0, 0, 640, 360), 50);
    const videoTrack = canvas.captureStream(1).getVideoTracks()[0];
    const screenTone = tone(880, 0.4);
    const display = new MediaStream([videoTrack, ...screenTone.getAudioTracks()]);
    let constraints;
    const originalDisplay = navigator.mediaDevices.getDisplayMedia;
    const originalMic = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      constraints = options;
      return display;
    };
    navigator.mediaDevices.getUserMedia = async ({ video }) =>
      video ? canvas.captureStream(20) : tone(440, 0.4);
    await ctx.resume();
    await share.startScreenShare();
    if (share.screenAudioStatus() !== 'active') throw new Error('Missing shared audio');
    const chunks = [];
    const video = document.createElement('video');
    document.body.append(video);
    const input = new OrdinaryLive(
      { videoSource: 'screen', frontCamera: true, mirror: false },
      video,
      ({ audio }) => chunks.push(audio),
      () => {},
      (error) => {
        throw error;
      },
    );
    await input.start();
    const waitChunk = async () => {
      const target = chunks.length + 2;
      const deadline = performance.now() + 7000;
      while (chunks.length < target) {
        if (performance.now() > deadline) throw new Error('Audio chunk timeout');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const audio = chunks.at(-1);
      const magnitude = (freq) => {
        let re = 0,
          im = 0;
        for (let i = 0; i < audio.length; i++) {
          re += audio[i] * Math.cos((2 * Math.PI * freq * i) / 16000);
          im += audio[i] * Math.sin((2 * Math.PI * freq * i) / 16000);
        }
        return (2 * Math.hypot(re, im)) / audio.length;
      };
      return {
        size: audio.length,
        mic440: magnitude(440),
        screen880: magnitude(880),
        peak: Math.max(...audio.map(Math.abs)),
      };
    };
    const mixed = await waitChunk();
    input.setMuted(true);
    const micMuted = await waitChunk();
    input.setMuted(false);
    share.setScreenAudioEnabled(false);
    const sharedOff = await waitChunk();
    share.setScreenAudioEnabled(true);
    await input.setVideoSource('camera');
    const cameraOnly = await waitChunk();
    await input.setVideoSource('screen');
    const sharedBack = await waitChunk();
    const controller = new SessionController({ id: 'test', protocol: 'fc' });
    controller.input = input;
    controller.mute();
    const fcMuted = await waitChunk();
    controller.mute();
    const fcUnmuted = await waitChunk();
    const audioTrack = display.getAudioTracks()[0];
    audioTrack.stop();
    audioTrack.dispatchEvent(new Event('ended'));
    const trackEndedStatus = share.screenAudioStatus();
    const trackEnded = await waitChunk();
    let ended = 0;
    const unsubscribe = share.onScreenShareEnded(() => ended++);
    videoTrack.dispatchEvent(new Event('ended'));
    const stopped = {
      status: share.screenAudioStatus(),
      ended,
      allTracksStopped: display.getTracks().every((t) => t.readyState === 'ended'),
    };
    unsubscribe();
    input.stop();
    const afterStop = chunks.length;
    share.setScreenAudioEnabled(true);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const stoppedEmitting = chunks.length === afterStop;
    // No system audio track: sharing must still succeed and use the mic at full gain.
    navigator.mediaDevices.getDisplayMedia = async () => canvas.captureStream(1);
    await share.startScreenShare();
    const noAudio = share.screenAudioStatus();
    share.stopScreenShare();
    clearInterval(repaint);
    video.remove();
    await ctx.close();
    navigator.mediaDevices.getDisplayMedia = originalDisplay;
    navigator.mediaDevices.getUserMedia = originalMic;
    return {
      constraints,
      mixed,
      micMuted,
      sharedOff,
      cameraOnly,
      sharedBack,
      fcMuted,
      fcUnmuted,
      trackEndedStatus,
      trackEnded,
      stopped,
      stoppedEmitting,
      noAudio,
    };
  });
  const present = (x, key, expected) =>
    assert.ok(Math.abs(x[key] - expected) < 0.025, `${key}: ${x[key]} expected ${expected}`);
  for (const k of ['mixed', 'sharedBack', 'fcUnmuted']) {
    assert.equal(results[k].size, 16000);
    present(results[k], 'mic440', 0.2);
    present(results[k], 'screen880', 0.2);
    assert.ok(results[k].peak <= 1);
  }
  for (const k of ['micMuted', 'fcMuted']) {
    present(results[k], 'mic440', 0);
    present(results[k], 'screen880', 0.2);
  }
  for (const k of ['sharedOff', 'cameraOnly', 'trackEnded']) {
    present(results[k], 'mic440', 0.4);
    present(results[k], 'screen880', 0);
  }
  assert.equal(results.trackEndedStatus, 'unavailable');
  assert.equal(results.stopped.status, 'off');
  assert.equal(results.stopped.ended, 1);
  assert.ok(results.stopped.allTracksStopped);
  assert.ok(results.stoppedEmitting);
  assert.equal(results.noAudio, 'unavailable');
  assert.ok(results.constraints.audio);
  console.log(JSON.stringify(results, null, 2));
  // UI: use a synthetic video + audio track to exercise the real sharing controls.
  await page.reload();
  await page.evaluate(() => {
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator();
    osc.connect(dest);
    osc.start();
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const c = canvas.getContext('2d');
    c.fillStyle = '#1b3544';
    c.fillRect(0, 0, 1280, 720);
    c.fillStyle = 'white';
    c.font = '36px sans-serif';
    c.fillText('Screen audio experiment', 80, 110);
    const stream = new MediaStream([
      ...canvas.captureStream(1).getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);
    window.shareRequests = [];
    window.shareResolutions = [];
    stream.getVideoTracks()[0].applyConstraints = async (video) => {
      window.shareResolutions.push(video);
    };
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      window.shareRequests.push(options.video);
      return stream;
    };
  });
  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  const moderate = page.getByRole('switch', { name: '较高清', exact: true });
  const maximum = page.getByRole('switch', { name: '最高清', exact: true });
  await moderate.click();
  await page.getByRole('button', { name: '收起高级选项', exact: true }).click();
  await page.getByRole('button', { name: '选择画面来源', exact: true }).click();
  await page.getByRole('menuitemradio', { name: '共享屏幕', exact: true }).click();
  const checkbox = page.getByRole('checkbox', { name: /共享声音/ });
  await checkbox.waitFor();
  assert.deepEqual(await page.evaluate(() => window.shareRequests), [
    { width: { max: 1440 }, height: { max: 1080 }, resizeMode: 'crop-and-scale' },
  ]);
  const video = page.locator('video').filter({ visible: true }).first();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('video')).some((video) => video.srcObject));
  const trackId = () => video.evaluate((element) => element.srcObject?.getVideoTracks()[0]?.id);
  const initialTrackId = await trackId();
  assert.ok(initialTrackId);
  await page.getByRole('button', { name: '高级选项', exact: true }).click();
  await maximum.click();
  await page.waitForFunction(() => window.shareResolutions.at(-1)?.resizeMode === 'none');
  assert.deepEqual(await page.evaluate(() => window.shareResolutions.at(-1)), { resizeMode: 'none' });
  await maximum.click();
  await page.waitForFunction(() => Object.keys(window.shareResolutions.at(-1)).length === 0);
  await page.getByRole('button', { name: '收起高级选项', exact: true }).click();
  assert.equal(await trackId(), initialTrackId);
  assert.equal(await page.evaluate(() => window.shareRequests.length), 1);
  assert.ok(await checkbox.isChecked());
  await checkbox.press('Space');
  assert.equal(await checkbox.isChecked(), false);
  assert.equal(
    await page.evaluate(async () =>
      (await import('/shared/media/screen-share.ts')).screenAudioStatus(),
    ),
    'disabled',
  );
  await checkbox.press('Space');
  assert.equal(await checkbox.isChecked(), true);
  if (process.env.SCREEN_AUDIO_SCREENSHOT)
    await page.screenshot({ path: process.env.SCREEN_AUDIO_SCREENSHOT, fullPage: true });
  const box = await page.locator('.screen-audio-controls').boundingBox();
  assert.ok(box && box.width > 200 && box.height > 30, JSON.stringify(box));
  console.log('UI controls passed:', JSON.stringify(box));
  assert.deepEqual(errors, [], 'Unexpected browser errors');
  console.log('Browser errors: none');
} finally {
  await browser.close();
}
