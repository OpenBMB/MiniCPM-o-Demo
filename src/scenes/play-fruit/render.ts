import { backdrop } from './backdrop';
import { airborne, cursor, flight, labels, split } from './draw';
import type { Orchard, Fruit } from './game';

/** 启动游戏动画和手势监听，向模型输入画布同步画面并返回释放函数。 */
export function animate(
  canvas: HTMLCanvasElement,
  game: Orchard,
  elapsed: () => number,
  output?: HTMLCanvasElement,
) {
  const c = canvas.getContext('2d', { alpha: false })!;
  const video = output?.getContext('2d', { alpha: false });
  const drawCursor = cursor(game);
  const trail: { x: number; y: number; at: number }[] = [];
  let pointer: number | undefined;
  let sliced = false;
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const w = canvas.width,
      h = canvas.height,
      ms = elapsed();
    const x = ((e.clientX - rect.left) * w) / rect.width;
    const y = ((e.clientY - rect.top) * h) / rect.height;
    const from = trail.at(-1) ?? { x, y };
    trail.push({ x, y, at: performance.now() });
    if (sliced) return;
    const dx = x - from.x,
      dy = y - from.y;
    let best = Infinity;
    let target: Fruit | undefined;
    for (const fruit of game.fruits) {
      const pos = flight(fruit, ms, w, h);
      const px = pos.x - from.x,
        py = pos.y - from.y;
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const distance = Math.hypot(px - t * dx, py - t * dy);
      const rank = t * Math.hypot(dx, dy) + distance;
      if (distance <= pos.r * 1.12 && rank < best) {
        best = rank;
        target = fruit;
      }
    }
    if (target) sliced = game.playerCut(target, ms);
  }
  function down(e: PointerEvent) {
    if (!output || pointer !== undefined || e.button !== 0 || elapsed() < 0) return;
    pointer = e.pointerId;
    sliced = false;
    trail.length = 0;
    canvas.setPointerCapture(pointer);
    move(e);
  }
  function up(e: PointerEvent) {
    if (pointer === e.pointerId) pointer = undefined;
  }
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('lostpointercapture', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerup', up);
  let lastCopy = -Infinity;
  let frame = 0,
    bg: HTMLCanvasElement;
  function resize() {
    const ratio = Math.min(2, window.devicePixelRatio);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width && canvas.height) bg = backdrop(canvas.width, canvas.height);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  function render(now: number) {
    frame = requestAnimationFrame(render);
    const w = canvas.width,
      h = canvas.height,
      ms = elapsed();
    if (!bg || !w || !h) return;
    c.drawImage(bg, 0, 0);
    if (ms >= 0) draw(ms, w, h);
    if (output && video && now - lastCopy >= 100) {
      const scale = Math.min(1, 960 / Math.max(w, h));
      const width = Math.round(w * scale),
        height = Math.round(h * scale);
      if (output.width !== width || output.height !== height) {
        output.width = width;
        output.height = height;
      }
      // 玩家只看水果本身。编号画在送给模型的副本上，缩放后仍与水果中心对齐。
      video.drawImage(canvas, 0, 0, width, height);
      video.save();
      video.scale(width / w, height / h);
      labels(video, game.fruits, ms, w, h, 1.12);
      video.restore();
      lastCopy = now;
    }
  }
  function draw(ms: number, w: number, h: number) {
    for (const e of game.effects) {
      const age = (ms - e.ms) / 1000;
      if (age >= 1.4 && age < 3) split(c, e.fruit, e.ms, age, w, h, e.player);
    }
    for (const fruit of game.fruits) airborne(c, fruit, ms, w, h);
    for (const e of game.effects) {
      const age = (ms - e.ms) / 1000;
      if (age >= 0 && age < 1.4) split(c, e.fruit, e.ms, age, w, h, e.player);
    }
    const now = performance.now();
    while (trail.length && now - trail[0].at > 165) trail.shift();
    if (trail.length > 1) {
      c.save();
      c.lineCap = 'round';
      c.strokeStyle = '#fff9dc';
      c.shadowBlur = 12;
      c.shadowColor = '#ff9900';
      c.lineWidth = Math.max(4, w * 0.005);
      c.beginPath();
      for (const point of trail) c.lineTo(point.x, point.y);
      c.stroke();
      c.restore();
    }
    if (output) drawCursor(c, ms, w, h);
  }
  frame = requestAnimationFrame(render);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('lostpointercapture', up);
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

/** 单独合成切割音效，不混入模型语音。 */
export function swoosh(audio: AudioContext) {
  if (audio.state !== 'running') return;
  const n = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.23), audio.sampleRate);
  const data = n.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] = (Math.random() - 0.5) * Math.sin((Math.PI * i) / data.length) * 0.32;
  const src = audio.createBufferSource(),
    filter = audio.createBiquadFilter(),
    now = audio.currentTime;
  src.buffer = n;
  filter.type = 'bandpass';
  filter.frequency.value = 4200;
  filter.frequency.exponentialRampToValueAtTime(330, now + 0.22);
  src.connect(filter).connect(audio.destination);
  src.start();
  const tone = audio.createOscillator(),
    gain = audio.createGain();
  tone.frequency.value = 680;
  tone.frequency.exponentialRampToValueAtTime(100, now + 0.12);
  gain.gain.setValueAtTime(0.038, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
  tone.connect(gain).connect(audio.destination);
  tone.start();
  tone.stop(now + 0.16);
}
