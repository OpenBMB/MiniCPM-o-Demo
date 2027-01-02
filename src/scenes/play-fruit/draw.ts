import { juice, sprite } from './art';
import { onArc } from './motion';
import type { Orchard, Fruit } from './game';

const tau = Math.PI * 2;
function noise(id: number) {
  const x = Math.sin(id * 172.885) * 18432;
  return x - Math.floor(x);
}
/** 将水果的归一化轨迹投影到当前画布，供绘制与手势命中检测共用。 */
export function flight(f: Fruit, ms: number, w: number, h: number) {
  const t = Math.max(0, Math.min(1, (ms - f.born) / (f.expires - f.born)));
  const k = f.id * 23;
  const wide = w > h * 1.04;
  const pos = onArc(f.arc, t);
  const perSecond = 1000 / (f.expires - f.born);
  const radius =
    Math.min(w * (wide ? 0.065 : 0.106), h * 0.099) *
    (0.85 + 0.22 * noise(k + 4)) *
    (f.name === '西瓜' ? 1.15 : 1);
  return {
    x: Math.max(radius, Math.min(w - radius, pos.x * w)),
    y: pos.y * h,
    r: radius,
    spin: (noise(k + 8) - 0.5) * 1.2 + (t - 0.5) * (noise(k + 6) > 0.5 ? 1 : -1) * 4.8,
    vx: pos.dx * w * perSecond,
    vy: pos.dy * h * perSecond,
  };
}

type Brush = CanvasRenderingContext2D;
function drawSkin(c: Brush, f: Fruit) {
  const banana = f.name === '香蕉';
  c.drawImage(sprite(f.name), banana ? -78 : -72, banana ? -94 : -72, 144, 144);
}

/** 将旋转的水果绘制到当前帧。 */
export function airborne(c: Brush, f: Fruit, ms: number, w: number, h: number) {
  const { x, y, r, spin } = flight(f, ms, w, h);
  c.save();
  c.translate(x, y);
  c.rotate(spin);
  c.scale(r / 50, r / 50);
  c.shadowColor = '#1e0813a6';
  c.shadowBlur = r * 0.22;
  c.shadowOffsetY = r * 0.26;
  c.shadowOffsetX = r * 0.1;
  drawSkin(c, f);
  c.restore();
}

/** 在模型的输入画布上标记水果编号。 */
export function labels(c: Brush, fruits: Fruit[], ms: number, w: number, h: number, scale: number) {
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // 编号跟随水果中心移动，但始终保持正向。
  for (const fruit of fruits) {
    const { x, y, r } = flight(fruit, ms, w, h);
    const id = String(fruit.id);
    const size = scale * Math.min(w * 0.045, h * 0.063, r * (id.length > 2 ? 0.54 : 0.65));
    const width = (id.length > 2 ? 1.98 : 1.5) * size;
    c.beginPath();
    c.roundRect(x - width / 2, y - size * 0.58, width, size * 1.16, size * 0.38);
    c.fillStyle = 'rgba(24, 12, 16, 0.86)';
    c.fill();
    c.strokeStyle = 'rgba(255, 235, 195, 0.8)';
    c.lineWidth = size * 0.04;
    c.stroke();
    c.font = 'bold ' + size + 'px Arial, sans-serif';
    c.fillStyle = '#fff';
    c.fillText(id, x, y + size * 0.045);
  }
  c.restore();
}

/** 绘制切开动画、果汁和加分效果。 */
export function split(c: Brush, f: Fruit, ms: number, t: number, w: number, h: number, player: boolean) {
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
    const size = r * (0.02 + 0.13 * noise(k + j + 153)) * (1 - Math.min(1, t / 2.8));
    const stain = j % 2 === 0;
    c.globalAlpha = stain ? 0.68 * Math.max(0, 1 - t / 3) : Math.max(0, 1 - t * 1.35);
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
      c.fillStyle = '#fff9cc80';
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
    const dist = side * (r * Math.min(0.42, t * 4.2) + Math.min(w, h) * 0.21 * t);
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
    // 切开后两半沿不同方向旋转，露出果肉。
    const small = f.name === '香蕉' || f.name === '葡萄';
    const width = f.name === '草莓' ? 0.79 : 0.97;
    c.scale(small ? 0.49 : width, (small ? 0.38 : 0.7) * (0.12 + 0.88 * Math.abs(Math.sin(t * 3.6))));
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
    c.shadowColor = player ? '#ffaf23' : '#64f6ff';
    c.shadowBlur = 17;
    c.fillStyle = player ? '#ffe78a' : '#a5f8ff';
    c.fill(new Path2D('M-192 33 Q-28 -44 181 20 Q-3 -14 -192 33'));
    c.fillStyle = 'white';
    c.fill(new Path2D('M-172 26 Q-19 -36 181 20 Q0 -17 -172 26'));
    c.restore();
  }
  if (t < 0.98) {
    c.globalAlpha = Math.min(1, (0.98 - t) * 3);
    c.rotate(-0.13);
    c.font = 'italic 1000 ' + Math.round(r * 0.85) + 'px Arial Black, sans-serif';
    c.textAlign = 'center';
    c.lineJoin = 'round';
    c.strokeStyle = '#431523';
    c.lineWidth = 6;
    c.fillStyle = player ? '#ffe78a' : '#a5f8ff';
    const dy = -r * (0.4 + 1.6 * t);
    c.strokeText('+' + f.points, 0, dy);
    c.fillText('+' + f.points, 0, dy);
  }
  c.restore();
}

/** 根据最近一次命中的时间和位置绘制光标。 */
export function cursor(game: Orchard) {
  const arrow = new Path2D('M0 0 L6 31 L13 23 L20 36 L26 33 L19 20 L30 19 Z');
  return (c: Brush, ms: number, w: number, h: number) => {
    if (!game.lastStrike) return;
    const { fruit, ms: hitAt } = game.lastStrike;
    if (ms - hitAt > 1550) return;
    const { x, y } = flight(fruit, hitAt, w, h);
    const scale = Math.max(0.75, Math.min(1.85, Math.min(w, h) / 620));
    c.save();
    c.globalAlpha = Math.min(1, (1550 - (ms - hitAt)) / 500);
    c.translate(x, y);
    c.scale(scale, scale);
    const age = (ms - hitAt) / 240;
    if (age >= 0 && age < 1) {
      c.strokeStyle = 'rgba(163,250,255,' + (1 - age) + ')';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 10 + age * 32, 0, tau);
      c.stroke();
      const tap = 1 - 0.22 * Math.sin(age * Math.PI);
      c.scale(tap, tap);
    }
    c.shadowBlur = 5;
    c.shadowColor = '#09202c';
    c.fillStyle = '#e2feff';
    c.strokeStyle = '#073047';
    c.lineWidth = 2.5;
    c.stroke(arrow);
    c.fill(arrow);
    const label = game.en ? 'AI Hero' : 'AI侠客';
    c.font = 'bold 14px Arial, sans-serif';
    const width = Math.ceil(c.measureText(label).width) + 14;
    const tx = x + (width + 25) * scale > w ? -width - 10 : 25;
    const ty = y < 40 * scale ? 14 : -25;
    c.fillStyle = '#70eeff';
    c.beginPath();
    c.roundRect(tx, ty, width, 22, 8);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = '#032931';
    c.textAlign = 'center';
    c.fillText(label, tx + width / 2, ty + 16);
    c.restore();
  };
}
