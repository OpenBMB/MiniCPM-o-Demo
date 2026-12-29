import { Battle, lanes, laneX as x, defense, exitTime } from "./battle";
const sky = ["#07122d", "#143567", "#091c39"];
const hull = new Path2D(
  "M0 -45 L12 -12 L45 11 L44 23 L16 14 L19 31 L9 26 L0 31 L-9 26 L-19 31 L-16 14 L-44 23 L-45 11 L-12 -12Z",
);
const tip = new Path2D("M0 -45 L10 13 L0 26 L-10 13Z");
const wing = new Path2D("M-42 14 L-11 -6 L-13 6Z M42 14 L11 -6 L13 6Z");
const foe = new Path2D(
  "M-50 -26 L-29 -16 L-11 -20 L0 -31 L11 -20 L29 -16 L50 -26 L40 7 L20 15 L14 6 L0 32 L-14 6 L-20 15 L-40 7Z",
);
const armor = new Path2D(
  "M-46 -20 L-31 -11 L-20 7 L-36 1 Z M46 -20 L31 -11 L20 7 L36 1 Z M0 -26 L12 -14 L0 14 L-12 -14Z",
);
export function draw(c: CanvasRenderingContext2D, g: Battle, ms: number) {
  const grad = c.createLinearGradient(0, 0, 0, 640);
  sky.forEach((s, i) => grad.addColorStop(i / 2, s));
  c.fillStyle = grad;
  c.fillRect(0, 0, 540, 640);
  const line = (
    a: number,
    b: number,
    d: number,
    e: number,
    color: string,
    w = 1,
  ) => {
    c.beginPath();
    c.moveTo(a, b);
    c.lineTo(d, e);
    c.lineWidth = w;
    c.strokeStyle = color;
    c.stroke();
  };
  for (let i = 0; i < 125; i++) {
    const u = (i * 151) % 540,
      v = (i * i * 13 + ms * (0.025 + (i % 3) * 0.037)) % 640;
    line(u, v, u, v + 2 + (i % 4), "#bae5ff60", (i % 2) + 1);
  }
  c.setLineDash([10, 12]);
  for (const u of [180, 360]) line(u, 0, u, 640, "#92bcf677", 2);
  line(0, defense, 540, defense, "#ffb57899", 2);
  c.setLineDash([]);
  function ship() {
    c.fillStyle = "#f02d4b";
    c.strokeStyle = "#ffad8a";
    c.lineWidth = 3;
    c.fill(foe);
    c.stroke(foe);
    c.fillStyle = "#ffb049";
    c.fill(armor);
    c.fillStyle = "#fff0dc";
    c.beginPath();
    c.arc(0, -7, 7, 0, 7);
    c.fill();
  }
  // A passed ship keeps its velocity at the line, then dives out of view.
  if (g.departing) {
    const t = (ms - g.departing.ms) / exitTime;
    const dy = g.velocity * exitTime;
    c.save();
    c.translate(g.departing.x, defense + dy * t + (250 - dy) * t * t);
    c.globalAlpha = 1 - 0.65 * t;
    for (const u of [-29, 29]) line(u, 0, u, -16 - 78 * t, "#ffae6290", 6);
    ship();
    c.restore();
  }
  c.font = "bold 26px sans-serif";
  c.textAlign = "center";
  for (const lane of lanes) {
    c.fillStyle = "#bfdbff";
    c.fillText(lane, x(lane), 625);
  }
  c.save();
  c.translate(g.position.x, g.position.y);
  ship();
  c.fillStyle = "#ff6271";
  for (let i = 0; i < g.hp; i++) c.fillRect(i * 40 - g.hp * 20 + 2, -52, 36, 9);
  c.restore();

  const px = g.playerX(ms);
  // Each shot keeps its own impact point, even if another call arrives
  // before the previous explosion has finished.
  for (let j = g.history.length - 1; j >= 0; j--) {
    const shot = g.history[j];
    const age = ms - shot.ms;
    if (age >= 480) break;
    if (!shot.lane) continue;
    const hit = shot.result !== "落空";
    const { x: bx, y: by } = hit ? shot.position : { x: x(shot.lane), y: 0 };
    c.save();
    if (age < 200) {
      c.globalAlpha = 1 - age / 200;
      c.shadowColor = "#42faff";
      c.shadowBlur = 12;
      line(px, 504, bx, by, "#35f6ff", 12);
      line(px, 504, bx, by, "white", 4);
      c.shadowBlur = 0;
    }
    if (hit) {
      const killed = shot.result === "击落";
      const t = Math.min(1, age / (killed ? 480 : 220));
      c.translate(bx, by);
      c.globalAlpha = 1 - t;
      if (killed) {
        for (const side of [-1, 1]) {
          c.save();
          c.translate(side * t * 54, 52 * t * t);
          c.rotate(side * t * 1.3);
          c.beginPath();
          c.rect(0, -36, side * 54, 72);
          c.clip();
          ship();
          c.restore();
        }
      }
      c.fillStyle = "#fff4be";
      c.beginPath();
      c.arc(0, 0, (killed ? 35 : 18) * (1 - t), 0, 2 * Math.PI);
      c.fill();
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const r = 14 + t * (killed ? 78 : 28);
        line(
          Math.cos(a) * r,
          Math.sin(a) * r,
          Math.cos(a) * (r + 16),
          Math.sin(a) * (r + 16),
          "#ffd68b",
          5,
        );
      }
    }
    c.restore();
  }
  c.save();
  c.translate(px, 548);
  for (const u of [-10, 10])
    line(u, 21, u, 37 + Math.sin(ms / 52) * 5, "#51edff", 7);
  c.fillStyle = "#228cff";
  c.strokeStyle = "#9deaff";
  c.lineWidth = 2;
  c.fill(hull);
  c.stroke(hull);
  c.fillStyle = "#e1f9ff";
  c.fill(tip);
  c.fill(wing);
  c.fillStyle = "#074a9c";
  c.beginPath();
  c.ellipse(0, -6, 5, 13, 0, 0, 7);
  c.fill();
  c.restore();
}
