// Paint original, high resolution cutouts once. Local fruit radius is 50.
type Brush = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
function disk(
  c: Brush,
  x: number,
  y: number,
  a: number,
  b: number,
  paint: string | CanvasGradient,
  r = 0,
) {
  c.fillStyle = paint;
  c.beginPath();
  c.ellipse(x, y, a, b, r, 0, TAU);
  c.fill();
}
function shape(c: Brush, path: string, paint: string | CanvasGradient) {
  c.fillStyle = paint;
  c.fill(new Path2D(path));
}
function glow(c: Brush, colors: string[], x = -19, y = -23, r = 80) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
function leaf(c: Brush, x: number, y: number, r: number, s = 1) {
  c.save();
  c.translate(x, y);
  c.rotate(r);
  c.scale(s, s);
  shape(
    c,
    "M0 0 Q13 -22 43 -10 Q25 15 0 0",
    glow(c, ["#d7fd5e", "#65bd18", "#156527"], 13, -10, 27),
  );
  shape(c, "M0 0 Q19 -7 40 -10 Q23 -8 0 0", "#f6ffc2");
  c.restore();
}
function stem(c: Brush) {
  shape(c, "M-3 -35 Q-1 -49 -11 -61 L-5 -64 Q5 -55 3 -35Z", "#60311b");
  shape(c, "M-2 -44 Q-3 -56 -10 -61 L-7 -62Z", "#e5a257");
  leaf(c, 0, -47, -0.21);
}
function shine(c: Brush) {
  disk(c, -24, -25, 14, 6, "#ffffe58a", -0.78);
  disk(c, -11, -34, 3.3, 2, "#fffbdcc2", -0.35);
}
function paint(c: Brush, name: string) {
  if (name === "香蕉") {
    shape(
      c,
      "M-55 15 Q-7 44 30 -35 L29 -51 L39 -53 L42 -36 C65 26 -8 70 -58 22 Z",
      glow(c, ["#fff99c", "#ffe939", "#ffb300", "#a75204"], -6, 9, 48),
    );
    shape(c, "M-53 20 Q8 57 35 -32 Q5 43 -53 20", "#fffbc8");
    shape(c, "M-49 27 Q25 62 41 -27 Q27 58 -49 27", "#d47e0077");
    shape(
      c,
      "M29 -51 L39 -53 L40 -46 L30 -43Z M-57 14 L-51 18 L-54 25 L-61 21Z",
      "#6f4020",
    );
    for (let i = 0; i < 11; i++)
      disk(
        c,
        16 + Math.sin(i * 8) * 6,
        19 + Math.sin(i) * 5,
        0.65,
        0.85,
        "#aa6206",
      );
  } else if (name === "葡萄") {
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4 - j; i++) {
        const x = (i - (3 - j) / 2) * 25,
          y = j * 23 - 32 + (i % 2) * 3;
        const g = glow(
          c,
          ["#da9bff", "#9b4adf", "#5b1b96", "#31075e", "#782a9b"],
          x - 7,
          y - 7,
          26,
        );
        disk(c, x, y, 16.8, 17.6, g);
        disk(c, x - 7, y - 9, 4.5, 2.6, "#fffaffad", -0.7);
      }
    stem(c);
    leaf(c, 1, -49, 3.22, 0.83);
  } else if (name === "草莓") {
    shape(
      c,
      "M0 56 C-17 55 -60 -12 -40 -36 Q-29 -51 0 -43 Q29 -51 40 -36 C60 -12 17 55 0 56",
      glow(c, ["#ff9474", "#ff303c", "#cc0022", "#830323"], -17, -25, 85),
    );
    for (let j = 0; j < 7; j++) {
      const y = -30 + j * 12,
        w = 39 - j * j * 0.64;
      for (let x = -w + 3 + (j % 2) * 5; x < w; x += 12) {
        disk(c, x, y, 2.5, 3.8, "#85001688", -x / 95);
        disk(c, x - 0.65, y - 0.6, 1.35, 2.5, "#ffdf7c", -x / 95);
      }
    }
    for (let j = 0; j < 6; j++) leaf(c, 0, -40, j * 1.047, 0.84);
    shine(c);
  } else if (name === "苹果") {
    shape(
      c,
      "M0 -37 C-43 -66 -65 -9 -38 29 C-21 58 -10 43 0 45 C23 62 48 27 49 -7 C51 -44 22 -54 0 -37Z",
      glow(c, ["#ffb168", "#ff4030", "#e00a18", "#920523", "#ff5442"]),
    );
    disk(c, 0, -35, 14, 4, "#71101b88");
    for (let i = 0; i < 88; i++)
      disk(
        c,
        Math.sin(i * 8) * 34,
        Math.cos(i * 1.7) * 29,
        0.65,
        0.69,
        "#ffdfae66",
      );
    stem(c);
    shine(c);
  } else if (name === "西瓜") {
    disk(
      c,
      0,
      0,
      53,
      51,
      glow(c, ["#d5f55c", "#87d331", "#38a831", "#0c5720", "#57a827"]),
    );
    c.save();
    c.beginPath();
    c.ellipse(0, 0, 53, 51, 0, 0, TAU);
    c.clip();
    for (let i = -3; i <= 3; i++) {
      c.beginPath();
      for (const s of [1, -1])
        for (let j = 0; j <= 45; j++) {
          const y = (j / 45 - 0.5) * Math.PI * s;
          c.lineTo(
            Math.sin(i * 0.5) * 54 * Math.cos(y) +
              s * (3.8 + Math.sin(j * 4.8 + i) * 1.8) * Math.cos(y) +
              2 * Math.sin(7 * y + i),
            52 * Math.sin(y),
          );
        }
      c.fillStyle = "#00512999";
      c.fill();
    }
    c.restore();
    shine(c);
  } else {
    disk(
      c,
      0,
      0,
      49,
      49,
      glow(c, ["#fff284", "#ffbb1c", "#ff8205", "#c84003", "#ff9b16"]),
    );
    for (let i = 0; i < 780; i++) {
      const a = i * 2.4,
        d = 48 * Math.sqrt(i / 780);
      disk(
        c,
        d * Math.sin(a),
        d * Math.cos(a),
        0.8,
        0.65,
        i % 2 ? "#ffefa644" : "#c354052e",
      );
    }
    leaf(c, 0, -43, -0.16, 0.8);
    shine(c);
  }
}

export const juice: Record<string, string> = {
  苹果: "#ff3c34",
  橙子: "#ffab19",
  西瓜: "#ff4158",
  香蕉: "#ffdd4b",
  葡萄: "#ce58ff",
  草莓: "#ff1946",
};
function flesh(c: Brush, name: string) {
  const melon = name === "西瓜",
    citrus = name === "橙子";
  disk(c, 0, 0, 50, 50, melon ? "#6bbc2d" : juice[name]);
  disk(c, 0, 0, 47, 47, "#fff3bb");
  if (citrus) {
    for (let i = 0; i < 10; i++) {
      c.rotate(TAU / 10);
      c.beginPath();
      c.arc(0, 0, 43, 0.028, 0.59);
      c.lineTo(5, 1);
      c.fillStyle = glow(c, ["#ffd750", "#ff8505"], 0, 0, 44);
      c.fill();
    }
  } else {
    const color =
      melon || name === "草莓"
        ? "#ff2840"
        : name === "葡萄"
          ? "#bb6cc0"
          : "#ffe495";
    disk(c, 0, 0, 43, 43, glow(c, ["#fff7bf", color], 0, 0, melon ? 8 : 40));
    for (let j = 0; j < (melon ? 13 : 5); j++) {
      c.rotate(TAU / (melon ? 13 : 5));
      disk(
        c,
        0,
        melon ? 32 : 10,
        1.7,
        4,
        melon || name === "苹果" ? "#501a18" : "#84383588",
      );
    }
  }
  for (let j = 0; j < 200; j++) {
    const d = Math.sqrt(j / 200) * 42;
    disk(
      c,
      d * Math.sin(j * 2.4),
      d * Math.cos(j * 2.4),
      1.6,
      0.8,
      "#ffffff45",
      j,
    );
  }
}
const cache = new Map<string, HTMLCanvasElement>();
export function sprite(name: string, inside = false) {
  const key = name + (inside ? "-cut" : "");
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = 360;
    const c = canvas.getContext("2d")!;
    c.scale(2.5, 2.5);
    c.translate(72, 72);
    if (inside) flesh(c, name);
    else paint(c, name);
    cache.set(key, canvas);
  }
  return canvas;
}

// Walnut grain, inlaid sun and layered peaks, cached at the viewport resolution.
export function backdrop(w: number, h: number) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const c = el.getContext("2d")!;
  let seed = 127;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  c.fillStyle = glow(
    c,
    ["#a15b37", "#78402e", "#4a2725", "#241620"],
    w * 0.45,
    h * 0.4,
    Math.max(h, w) * 0.72,
  );
  c.fillRect(0, 0, w, h);
  const board = Math.max(w / 9, h / 8);
  for (let left = -board * 0.3; left < w; left += board) {
    c.fillStyle = "rgba(28,9,15," + rand() * 0.2 + ")";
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
          (x - knot) *
          Math.exp(
            -(((x - knot) / board) ** 2 * 28 + ((y - ky) / board) ** 2 * 3),
          );
        c.lineTo(
          x +
            warp +
            board *
              (0.013 * Math.sin((x / board) * 8 + (y / board) * 2) +
                0.003 * rand()),
          y,
        );
      }
      c.strokeStyle = i % 3 ? "#24091920" : "#ffbd791a";
      c.lineWidth = (rand() * board) / 62;
      c.stroke();
    }
    c.fillStyle = "#220b1399";
    c.fillRect(left, 0, board * 0.022, h);
    c.fillStyle = "#ffc07844";
    c.fillRect(left + board * 0.022, 0, board * 0.008, h);
  }
  c.save();
  c.globalAlpha = 0.12;
  const radius = Math.min(h * 0.33, w * 0.29);
  disk(c, w / 2, h * 0.51, radius, radius, "#ffb257");
  c.strokeStyle = "#ffd58b";
  c.lineWidth = radius * 0.014;
  c.beginPath();
  c.arc(w / 2, h * 0.51, radius * 1.07, 0, TAU);
  c.stroke();
  c.restore();
  for (let j = 0; j < 3; j++) {
    c.fillStyle = ["#31162640", "#240d2350", "#190e21a6"][j];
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
  shade.addColorStop(0, "#130918aa");
  shade.addColorStop(0.26, "#13091800");
  shade.addColorStop(0.68, "#13091800");
  shade.addColorStop(1, "#130918df");
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);
  return el;
}
