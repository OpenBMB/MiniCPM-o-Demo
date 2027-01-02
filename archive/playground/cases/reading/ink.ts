import type { Tool } from "../../app/catalog";
const colors = { green: "#008255", blue: "#1a60d3", orange: "#cc5006" };
const kinds = [
  "circle",
  "underline",
  "arrow",
  "note",
  "undo",
  "clear",
] as const;
export const annotate: Tool = {
  type: "function",
  function: {
    name: "annotate",
    description:
      "在当前文章画面画一笔。circle 圈外接框，underline 划线，arrow 画箭头，note 在空白处写短注，undo 撤销最后一笔，clear 清除全文批注。",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: kinds },
        box: {
          type: "array",
          items: { type: "number", minimum: 0, maximum: 1000 },
          description:
            "当前画面左上为 0,0，右下为 1000,1000。圈用外接框 [左,上,右,下]，线和箭头用 [起点x,起点y,终点x,终点y]。文字用 [左,上]。撤销和清空无需坐标。",
        },
        text: { type: "string", description: "仅 note，最多 12 个字。" },
        color: { type: "string", enum: Object.keys(colors) },
      },
      required: ["kind"],
    },
  },
};
type Kind = (typeof kinds)[number];
export type View = { left: number; top: number; width: number; height: number };
export type Mark = { kind: Kind; box: number[]; color: string; text: string };

export function parse(raw: unknown, view: View): Mark {
  const args = typeof raw === "string" ? JSON.parse(raw) : raw;
  const {
    kind,
    box,
    color = "green",
    text = "",
  } = args as {
    kind: Kind;
    box: number[];
    color: keyof typeof colors;
    text: string;
  };
  if (!kinds.includes(kind)) throw Error("未知批注类型。");
  if (kind === "undo" || kind === "clear")
    return { kind, box: [], color: "", text: "" };
  if (!Object.hasOwn(colors, color))
    throw Error("请选择 green、blue 或 orange。");
  if (
    !Array.isArray(box) ||
    box.length !== (kind === "note" ? 2 : 4) ||
    !box.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)
  )
    throw Error("请按画面 0 到 1000 的坐标提供 box。");
  if (
    kind === "note" &&
    (typeof text !== "string" || !text.trim() || [...text].length > 12)
  )
    throw Error("请用 1 至 12 个字批注。");
  const points = box.map((n, i) =>
    i % 2
      ? view.top + (n * view.height) / 1000
      : view.left + (n * view.width) / 1000,
  );
  const [x, y, u, v] = points;
  if (
    kind === "circle"
      ? Math.abs(u - x) < 3 || Math.abs(v - y) < 3
      : kind !== "note" && Math.hypot(u - x, v - y) < 3
  )
    throw Error("范围太小，请重选位置。");
  return {
    kind,
    box: points,
    text: kind === "note" ? text.trim() : "",
    color: colors[color],
  };
}

export function paint(
  ctx: CanvasRenderingContext2D,
  mark: Mark,
  progress: number,
  paperWidth: number,
  paperHeight: number,
) {
  const {
    kind,
    box: [x, y, u, v],
    color,
    text,
  } = mark;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  if (kind === "circle") {
    ctx.ellipse(
      (x + u) / 2,
      (y + v) / 2,
      Math.abs(u - x) / 2,
      Math.abs(v - y) / 2,
      0,
      -0.5,
      -0.5 + progress * 6.4,
    );
  } else if (kind === "note") {
    ctx.font = '600 16px "Kaiti SC","PingFang SC",sans-serif';
    const left = Math.max(
      4,
      Math.min(x, paperWidth - ctx.measureText(text).width - 6),
    );
    const top = Math.min(y, paperHeight - 24);
    ctx.globalAlpha = progress;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#fffefa";
    ctx.strokeText(text, left, top + 16);
    ctx.fillText(text, left, top + 16);
  } else {
    const a = Math.atan2(v - y, u - x);
    const length = Math.hypot(u - x, v - y);
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.moveTo(0, 0);
    ctx.lineTo(progress * length, 0);
    if (kind === "arrow" && progress === 1) {
      const head = Math.min(12, length * 0.4);
      ctx.moveTo(length - head, -head * 0.54);
      ctx.lineTo(length, 0);
      ctx.lineTo(length - head, head * 0.54);
    }
  }
  ctx.stroke();
  ctx.restore();
}
