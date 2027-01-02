import { backdrop, juice, sprite } from "./art";
import { onArc } from "./motion";
import type { Orchard, Fruit, Aim } from "./game";

const tau = Math.PI * 2;
function noise(id: number) {
  const x = Math.sin(id * 172.885) * 18432;
  return x - Math.floor(x);
}
function flight(f: Fruit, ms: number, w: number, h: number) {
  const t = f.still
    ? 0.5
    : Math.max(0, Math.min(1, (ms - f.born) / (f.expires - f.born)));
  const k = f.id * 23;
  const wide = w > h * 1.04;
  const pos = f.arc ? onArc(f.arc, t) : lanePosition(f, t, k, wide);
  const perSecond = 1000 / (f.expires - f.born);
  const radius =
    Math.min(w * (wide ? 0.065 : 0.106), h * 0.099) *
    (0.85 + 0.22 * noise(k + 4)) *
    (f.name === "西瓜" ? 1.15 : 1);
  return {
    x: Math.max(radius, Math.min(w - radius, pos.x * w)),
    y: pos.y * h,
    r: radius,
    spin:
      (noise(k + 8) - 0.5) * 1.2 +
      (t - 0.5) * (noise(k + 6) > 0.5 ? 1 : -1) * 4.8,
    vx: pos.dx * w * perSecond,
    vy: pos.dy * h * perSecond,
  };
}

// Preserve the baseline for the separate grounding and text experiments.
function lanePosition(f: Fruit, t: number, k: number, wide: boolean) {
  const lane = wide ? (f.slot + 0.5) / 6 : ((f.slot % 3) + 0.5) / 3;
  const range = wide ? 0.038 : 0.065;
  const centre = 0.5 + (lane - 0.5) * 0.93;
  const vx =
    (noise(k + 1) > 0.5 ? 1 : -1) * (0.55 + 0.45 * noise(k + 2)) * range;
  const apex = wide
    ? 0.216 + 0.25 * noise(k) + (f.slot % 2) * 0.085
    : 0.19 + 0.17 * noise(k) + Math.floor(f.slot / 3) * 0.27;
  return {
    x: centre + vx * (2 * t - 1),
    y: apex + (1.02 - apex) * (2 * t - 1) ** 2,
    dx: vx * 2,
    dy: (1.02 - apex) * (2 * t - 1) * 4,
  };
}

type Brush = CanvasRenderingContext2D;
// Reverse airborne()'s transform and test only solid pixels on intact fruit.
// A shadow, an empty part of a banana's rectangle, or a cut half cannot score.
export function fruitAt(
  fruits: Fruit[],
  ms: number,
  w: number,
  h: number,
  aim: Aim,
) {
  if (!w || !h || ms < 0) return;
  const px = Math.min(w - 1, Math.floor((w * aim.x) / 1000)) + 0.5;
  const py = Math.min(h - 1, Math.floor((h * aim.y) / 1000)) + 0.5;
  for (let i = fruits.length - 1; i >= 0; i--) {
    const f = fruits[i];
    const { x, y, r, spin } = flight(f, ms, w, h);
    const dx = ((px - x) * 50) / r,
      dy = ((py - y) * 50) / r;
    const sx = 72 + dx * Math.cos(spin) + dy * Math.sin(spin);
    const sy = 72 - dx * Math.sin(spin) + dy * Math.cos(spin);
    if (sx < 0 || sy < 0 || sx >= 144 || sy >= 144) continue;
    const img = sprite(f.name);
    const alpha = img
      .getContext("2d")!
      .getImageData(
        Math.floor((sx * img.width) / 144),
        Math.floor((sy * img.height) / 144),
        1,
        1,
      ).data[3];
    if (alpha >= 128) return f;
  }
}

function showClick(c: Brush, game: Orchard, ms: number, w: number, h: number) {
  const last = game.history.at(-1);
  if (!last?.aim || ms - last.ms > 720) return;
  const { x, y, box } = last.aim;
  c.save();
  c.globalAlpha = Math.min(1, (720 - ms + last.ms) / 240);
  c.lineWidth = Math.max(2, w / 420);
  c.shadowColor = "#111";
  c.shadowBlur = 5;
  c.strokeStyle = last.hit.length ? "#87ffff" : "#ff8278";
  if (box)
    c.strokeRect(
      (box[0] * w) / 1000,
      (box[1] * h) / 1000,
      ((box[2] - box[0]) * w) / 1000,
      ((box[3] - box[1]) * h) / 1000,
    );
  c.translate((x * w) / 1000, (y * h) / 1000);
  const r = Math.max(9, Math.min(w, h) * 0.026);
  c.beginPath();
  c.arc(0, 0, r, 0, tau);
  c.moveTo(-1.4 * r, 0);
  c.lineTo(1.4 * r, 0);
  c.moveTo(0, -1.4 * r);
  c.lineTo(0, 1.4 * r);
  c.stroke();
  c.restore();
}
// On a curved banana, the center of the sprite is empty. Put the pivot
// through the flesh in the numbered game, including the frame it splits.
function drawSkin(c: Brush, f: Fruit) {
  const banana = f.arc && f.name === "香蕉";
  c.drawImage(sprite(f.name), banana ? -78 : -72, banana ? -94 : -72, 144, 144);
}

function airborne(c: Brush, f: Fruit, ms: number, w: number, h: number) {
  const { x, y, r, spin } = flight(f, ms, w, h);
  c.save();
  c.translate(x, y);
  c.rotate(spin);
  c.scale(r / 50, r / 50);
  c.shadowColor = "#1e0813a6";
  c.shadowBlur = r * 0.22;
  c.shadowOffsetY = r * 0.26;
  c.shadowOffsetX = r * 0.1;
  drawSkin(c, f);
  c.restore();
}

function labels(
  c: Brush,
  fruits: Fruit[],
  ms: number,
  w: number,
  h: number,
  scale: number,
) {
  c.save();
  c.textAlign = "center";
  c.textBaseline = "middle";
  // Use the same pivot as the sprite, without its rotation. Canvas clipping
  // carries the badge through the bottom edge together with the fruit.
  for (const fruit of fruits) {
    const { x, y, r } = flight(fruit, ms, w, h);
    const id = String(fruit.id);
    const size =
      scale * Math.min(w * 0.045, h * 0.063, r * (id.length > 2 ? 0.54 : 0.65));
    const width = (id.length > 2 ? 1.98 : 1.5) * size;
    c.beginPath();
    c.roundRect(
      x - width / 2,
      y - size * 0.58,
      width,
      size * 1.16,
      size * 0.38,
    );
    c.fillStyle = "rgba(24, 12, 16, 0.86)";
    c.fill();
    c.strokeStyle = "rgba(255, 235, 195, 0.8)";
    c.lineWidth = size * 0.04;
    c.stroke();
    c.font = "bold " + size + "px Arial, sans-serif";
    c.fillStyle = "#fff";
    c.fillText(id, x, y + size * 0.045);
  }
  c.restore();
}

function split(
  c: Brush,
  f: Fruit,
  ms: number,
  t: number,
  w: number,
  h: number,
  player: boolean,
) {
  const { x, y, r, spin, vx, vy } = flight(f, ms, w, h);
  const k = f.id * 23,
    angle = (noise(k + 3) - 0.5) * 1.65;
  c.save();
  c.translate(x, y);
  const color = juice[f.name];
  c.save();
  c.rotate(angle);
  for (let j = 0; j < 54; j++) {
    const a = noise(k + j) * tau,
      d = 0.1 + noise(k + j + 70) * 1.9,
      speed = (1 - Math.exp(-t * 13)) * d;
    const size =
      r * (0.02 + 0.13 * noise(k + j + 153)) * (1 - Math.min(1, t / 2.8));
    const stain = j % 2 === 0;
    c.globalAlpha = stain
      ? 0.68 * Math.max(0, 1 - t / 3)
      : Math.max(0, 1 - t * 1.35);
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(
      Math.cos(a) * r * speed * 1.4,
      Math.sin(a) * r * speed + (stain ? 0 : t * t * h * 0.6),
      size * (stain ? 1 : 2),
      size,
      a,
      0,
      tau,
    );
    c.fill();
    if (!stain) {
      c.fillStyle = "#fff9cc80";
      c.fillRect(
        Math.cos(a) * r * speed * 1.4,
        Math.sin(a) * r * speed + t * t * h * 0.6,
        size * 0.5,
        size * 0.4,
      );
    }
  }
  c.restore();
  if (t > 1.4) {
    c.restore();
    return;
  }
  for (const side of [-1, 1]) {
    c.save();
    const dist =
      side * (r * Math.min(0.42, t * 4.2) + Math.min(w, h) * 0.21 * t);
    c.translate(
      vx * t - Math.sin(angle) * dist + side * r * t * 1.7,
      Math.cos(angle) * dist + vy * t * 0.28 - h * 0.3 * t + h * 0.96 * t * t,
    );
    c.rotate(angle + side * t * 2.8);
    c.scale(r / 50, r / 50);
    c.save();
    c.beginPath();
    c.rect(-96, side === 1 ? -2 : -98, 192, 100);
    c.clip();
    c.rotate(spin - angle);
    drawSkin(c, f);
    c.restore();
    // A freshly exposed face turns toward the viewer as the halves separate.
    const small = f.name === "香蕉" || f.name === "葡萄";
    c.scale(
      small ? 0.49 : f.name === "草莓" ? 0.79 : 0.97,
      (small ? 0.38 : 0.7) * (0.12 + 0.88 * Math.abs(Math.sin(t * 3.6))),
    );
    c.drawImage(sprite(f.name, true), -72, -72, 144, 144);
    c.restore();
  }
  if (t < 0.46) {
    c.save();
    c.rotate(angle);
    c.globalAlpha = Math.max(0, 1 - t / 0.46);
    c.scale(r / 50, r / 50);
    const sweep = Math.min(1, t / 0.13);
    c.translate(58 * (sweep - 1) + t * 64, 0);
    c.scale(0.46 + 0.54 * sweep, 1);
    c.shadowColor = player ? "#ffaf23" : "#64f6ff";
    c.shadowBlur = 17;
    c.fillStyle = player ? "#ffe78a" : "#a5f8ff";
    c.fill(new Path2D("M-192 33 Q-28 -44 181 20 Q-3 -14 -192 33"));
    c.fillStyle = "white";
    c.fill(new Path2D("M-172 26 Q-19 -36 181 20 Q0 -17 -172 26"));
    c.restore();
  }
  if (t < 0.98) {
    c.globalAlpha = Math.min(1, (0.98 - t) * 3);
    c.rotate(-0.13);
    c.font =
      "italic 1000 " + Math.round(r * 0.85) + "px Arial Black, sans-serif";
    c.textAlign = "center";
    c.lineJoin = "round";
    c.strokeStyle = "#431523";
    c.lineWidth = 6;
    c.fillStyle = player ? "#ffe78a" : "#a5f8ff";
    const dy = -r * (0.4 + 1.6 * t);
    c.strokeText("+" + f.points, 0, dy);
    c.fillText("+" + f.points, 0, dy);
  }
  c.restore();
}

// Mark the last hit without delaying the batch or interpolating between targets.
function cursor(game: Orchard) {
  const arrow = new Path2D("M0 0 L6 31 L13 23 L20 36 L26 33 L19 20 L30 19 Z");
  return (c: Brush, ms: number, w: number, h: number) => {
    const batch = game.history.at(-1);
    const last = batch?.hit.at(-1);
    if (!batch || !last || ms - batch.ms > 1550) return;
    const { x, y } = flight(last, batch.ms, w, h);
    const scale = Math.max(0.75, Math.min(1.85, Math.min(w, h) / 620));
    c.save();
    c.globalAlpha = Math.min(1, (1550 - (ms - batch.ms)) / 500);
    c.translate(x, y);
    c.scale(scale, scale);
    const age = (ms - batch.ms) / 240;
    if (age >= 0 && age < 1) {
      c.strokeStyle = "rgba(163,250,255," + (1 - age) + ")";
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 10 + age * 32, 0, tau);
      c.stroke();
      const tap = 1 - 0.22 * Math.sin(age * Math.PI);
      c.scale(tap, tap);
    }
    c.shadowBlur = 5;
    c.shadowColor = "#09202c";
    c.fillStyle = "#e2feff";
    c.strokeStyle = "#073047";
    c.lineWidth = 2.5;
    c.stroke(arrow);
    c.fill(arrow);
    const tx = x + 70 * scale > w ? -48 : 25;
    const ty = y < 40 * scale ? 14 : -25;
    c.fillStyle = "#70eeff";
    c.beginPath();
    c.roundRect(tx, ty, 37, 22, 8);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = "#032931";
    c.font = "bold 14px Arial";
    c.textAlign = "center";
    c.fillText("O5.5", tx + 18.5, ty + 16);
    c.restore();
  };
}

export function animate(
  canvas: HTMLCanvasElement,
  game: Orchard,
  elapsed: () => number,
  output?: HTMLCanvasElement,
) {
  const c = canvas.getContext("2d", { alpha: false })!;
  const video = output?.getContext("2d", { alpha: false });
  const drawCursor = cursor(game);
  let drawn: Fruit[] = [],
    drawnAt = -1;
  if (game.grounding)
    game.hitTest = (aim) =>
      fruitAt(drawn, drawnAt, canvas.width, canvas.height, aim);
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
      const t = Math.min(
        1,
        Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)),
      );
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
    if (!output || pointer !== undefined || e.button !== 0 || elapsed() < 0)
      return;
    pointer = e.pointerId;
    sliced = false;
    trail.length = 0;
    canvas.setPointerCapture(pointer);
    move(e);
  }
  function up(e: PointerEvent) {
    if (pointer === e.pointerId) pointer = undefined;
  }
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("lostpointercapture", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerup", up);
  let lastCopy = -Infinity;
  let frame = 0,
    bg: HTMLCanvasElement;
  function resize() {
    const ratio = Math.min(2, window.devicePixelRatio);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width && canvas.height)
      bg = backdrop(canvas.width, canvas.height);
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
      // Black out only the video source. Commands still reach the same game.
      if (game.covered) {
        video.fillStyle = "#000";
        video.fillRect(0, 0, width, height);
      } else video.drawImage(canvas, 0, 0, width, height);
      lastCopy = now;
    }
    // Keep the diagnostic reticle out of the next model input.
    if (game.grounding) showClick(c, game, ms, w, h);
  }
  function draw(ms: number, w: number, h: number) {
    for (const e of game.effects) {
      const age = (ms - e.ms) / 1000;
      if (age >= 1.4 && age < 3) split(c, e.fruit, e.ms, age, w, h, e.player);
    }
    if (game.grounding) {
      drawn = game.fruits;
      drawnAt = ms;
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
      c.lineCap = "round";
      c.strokeStyle = "#fff9dc";
      c.shadowBlur = 12;
      c.shadowColor = "#ff9900";
      c.lineWidth = Math.max(4, w * 0.005);
      c.beginPath();
      for (const point of trail) c.lineTo(point.x, point.y);
      c.stroke();
      c.restore();
    }
    if (output && !game.grounding) {
      drawCursor(c, ms, w, h);
      labels(c, game.fruits, ms, w, h, game.single ? 1.12 : 1);
    }
  }
  frame = requestAnimationFrame(render);
  return () => {
    game.hitTest = undefined;
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    canvas.removeEventListener("lostpointercapture", up);
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

// Short procedural air sweep and impact, separate from O5.5's speech channel.
export function swoosh(audio: AudioContext) {
  if (audio.state !== "running") return;
  const n = audio.createBuffer(
    1,
    Math.floor(audio.sampleRate * 0.23),
    audio.sampleRate,
  );
  const data = n.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] =
      (Math.random() - 0.5) * Math.sin((Math.PI * i) / data.length) * 0.32;
  const src = audio.createBufferSource(),
    filter = audio.createBiquadFilter(),
    now = audio.currentTime;
  src.buffer = n;
  filter.type = "bandpass";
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
