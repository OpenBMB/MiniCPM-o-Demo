import { disk, glow } from './art';

/** 仅在画布尺寸变化时重新绘制木纹和山景。 */
export function backdrop(w: number, h: number) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const c = el.getContext('2d')!;
  let seed = 127;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  c.fillStyle = glow(
    c,
    ['#a15b37', '#78402e', '#4a2725', '#241620'],
    w * 0.45,
    h * 0.4,
    Math.max(h, w) * 0.72,
  );
  c.fillRect(0, 0, w, h);
  const board = Math.max(w / 9, h / 8);
  for (let left = -board * 0.3; left < w; left += board) {
    c.fillStyle = 'rgba(28,9,15,' + rand() * 0.2 + ')';
    c.fillRect(left, 0, board, h);
    const knot = left + board * (0.25 + rand() * 0.5),
      ky = rand() * h;
    for (let i = 0; i < 220; i++) {
      const x = left + board * rand(),
        t = rand() * h,
        stop = t + h * rand() * 0.9;
      c.beginPath();
      for (let y = t - h * 0.18; y < stop; y += h / 90) {
        const warp =
          (x - knot) * Math.exp(-(((x - knot) / board) ** 2 * 28 + ((y - ky) / board) ** 2 * 3));
        c.lineTo(
          x + warp + board * (0.013 * Math.sin((x / board) * 8 + (y / board) * 2) + 0.003 * rand()),
          y,
        );
      }
      c.strokeStyle = i % 3 ? '#24091920' : '#ffbd791a';
      c.lineWidth = (rand() * board) / 62;
      c.stroke();
    }
    c.fillStyle = '#220b1399';
    c.fillRect(left, 0, board * 0.022, h);
    c.fillStyle = '#ffc07844';
    c.fillRect(left + board * 0.022, 0, board * 0.008, h);
  }
  c.save();
  c.globalAlpha = 0.12;
  const radius = Math.min(h * 0.33, w * 0.29);
  disk(c, w / 2, h * 0.51, radius, radius, '#ffb257');
  c.strokeStyle = '#ffd58b';
  c.lineWidth = radius * 0.014;
  c.beginPath();
  c.arc(w / 2, h * 0.51, radius * 1.07, 0, Math.PI * 2);
  c.stroke();
  c.restore();
  for (let j = 0; j < 3; j++) {
    c.fillStyle = ['#31162640', '#240d2350', '#190e21a6'][j];
    c.beginPath();
    c.moveTo(0, h);
    for (let i = 0; i <= 150; i++) {
      const x = i / 150,
        y =
          0.55 +
          j * 0.15 +
          0.12 * Math.sin(x * 6 + j * 2) +
          0.11 * Math.abs(Math.sin(x * 14 + j)) +
          0.017 * rand();
      c.lineTo(x * w, y * h);
    }
    c.lineTo(w, h);
    c.fill();
  }
  const shade = c.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, '#130918aa');
  shade.addColorStop(0.26, '#13091800');
  shade.addColorStop(0.68, '#13091800');
  shade.addColorStop(1, '#130918df');
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);
  return el;
}
