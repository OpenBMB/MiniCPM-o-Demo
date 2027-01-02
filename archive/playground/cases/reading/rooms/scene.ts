import type { Tool } from "../../../app/catalog";
import type {
  Scene,
  SceneContext,
} from "../../../../app/playground/shared/session/types";
import { t } from "../../../../app/playground/shared/i18n";
import living from "./81810.jpg";
import lounge from "./55226.jpg";
import kitchen from "./257102.jpg";
import desk from "./155107.jpg";
import { point, wordMark } from "../english/point";
import "./rooms.css";

export const rooms = [
  { title: "日光客厅", src: living, source: "4740080147" },
  { title: "暖光会客区", src: lounge, source: "4195628235" },
  { title: "开放式餐厨", src: kitchen, source: "6872015740" },
  { title: "居家书桌", src: desk, source: "4746425318" },
];

const axes = { x1: "左边界", y1: "上边界", x2: "右边界", y2: "下边界" };
export const locate: Tool = {
  type: "function",
  function: {
    name: "locate",
    description:
      "圈出目标，返回紧贴目标的矩形外接框。画面左上角为(0,0)，右下角为(1000,1000)，横纵坐标按画面宽高分别归一化。",
    parameters: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(axes).map(([name, description]) => [
          name,
          { type: "integer", minimum: 0, maximum: 1000, description },
        ]),
      ),
      required: Object.keys(axes),
    },
  },
};

function parse(raw: unknown) {
  const args = typeof raw === "string" ? JSON.parse(raw) : raw;
  const [l, t, r, b] = Object.keys(axes).map((k) => args?.[k]);
  if (
    ![l, t, r, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) ||
    r <= l ||
    b <= t
  )
    throw Error("invalid");
  return { cx: (l + r) / 2, cy: (t + b) / 2, rx: (r - l) / 2, ry: (b - t) / 2 };
}

export async function loadRoom(
  index: number,
  english: boolean,
  upload: string,
) {
  const tool = english ? point : locate;
  const room = upload ? { src: upload, title: "我的图片" } : rooms[index];
  const img = new Image();
  img.src = room.src;
  await img.decode().catch(() => {
    throw Error("照片加载失败，请返回重选。");
  });
  // Keep the input identical across turns, with no layout, captions, or marks.
  const frame = document.createElement("canvas");
  frame.width = img.naturalWidth;
  frame.height = img.naturalHeight;
  frame.setAttribute("role", "img");
  frame.setAttribute("aria-label", t(room.title));
  const paint = () =>
    frame.getContext("2d", { alpha: false })!.drawImage(img, 0, 0);
  let revision = 0;
  function create(ctx: SceneContext): Scene {
    let ready = false;
    const started = new Map<string, number>(),
      finished = new Set<string>();
    const wrapper = document.createElement("div");
    wrapper.className = "room-image";
    wrapper.style.setProperty("--ratio", String(frame.width / frame.height));
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 1000 1000");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const pause = () => {
      ready = false;
      started.clear();
    };
    return {
      tools: () => [tool],
      render() {
        wrapper.prepend(frame);
        if (!english) wrapper.append(svg);
        ctx.stageEl.replaceChildren(wrapper);
        paint();
      },
      onReady() {
        ready = true;
        paint();
        ctx.getClient()?.sendStandaloneEvent({
          eventId: (english ? "english_" : "room_") + crypto.randomUUID(),
          content: english
            ? "现在只说开场白，立刻停下来等我选。没有听到我明确选择，不要开始教学。"
            : "开始。请看这张室内照片，用中文边讲边圈，先从一件显眼的家具讲起。",
        });
      },
      onToolCallBegin(e) {
        if (ready && e.tool_call_id) started.set(e.tool_call_id, revision);
      },
      onToolCallDone(e) {
        const id = e.tool_call_id;
        if (!ready || !id || finished.has(id)) return;
        finished.add(id);
        const stale = started.has(id) && started.get(id) !== revision;
        started.delete(id);
        let error = "";
        if (stale) error = "用户已插话，刚才的圈选已取消，请优先回应用户。";
        else {
          try {
            if (e.error || e.call?.name !== tool.function.name)
              throw Error("invalid tool");
            if (english) {
              const mark = wordMark(e.call.arguments);
              wrapper.replaceChildren(frame, mark);
            } else {
              const bounds = parse(e.call.arguments);
              const ring = document.createElementNS(ns, "ellipse");
              for (const [key, value] of Object.entries(bounds))
                ring.setAttribute(key, String(value));
              ring.setAttribute("pathLength", "1");
              ring.setAttribute("vector-effect", "non-scaling-stroke");
              svg.replaceChildren(ring);
            }
          } catch {
            error = english
              ? "未指向。请传入 0 到 1000 的整数 x 和 y，以及简短的英文名称 word。"
              : "未画圈。请用 locate 传入 0 至 1000 内的四个整数，左上坐标应小于右下坐标。";
          }
        }
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          content:
            error || (english ? "已显示箭头和英文名称。" : "这一处已圈出。"),
        });
        if (error) return { error };
      },
      pause,
      dispose() {
        pause();
        wrapper.remove();
      },
    };
  }
  return {
    create,
    frame,
    interrupt() {
      revision++;
    },
  };
}
