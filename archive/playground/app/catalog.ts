import {
  AudioLines,
  Cherry,
  Plane,
  Speech,
  PencilLine,
  BookOpen,
  BookOpenText,
  ShoppingBag,
  Headphones,
} from "lucide-react";
import type {
  Scene,
  SceneContext,
} from "../../app/playground/shared/session/types";
import { getLang } from "../../app/playground/shared/i18n";
export const featured = [
  {
    id: "fruit",
    title: "切水果",
    icon: Cherry,
    headline: "和 O5.5 一起切水果",
    hint: ["point", "box", "still"].includes(new URLSearchParams(location.search).get("fruit") ?? "")
      ? "无编号定位实验 · 观察 O5.5 的落点，试试说「只切西瓜」。"
      : new URLSearchParams(location.search).get("fruit") === "text"
        ? "文字对照版 · O5.5 读取水果清单。试试说「只切红色的」。"
        : [null, "speech", "sequence"].includes(new URLSearchParams(location.search).get("fruit"))
          ? "说「先切香蕉，再切苹果，最后切葡萄」。第一刀后改口「换成草莓、橙子」，看 O5.5 能不能跟上。"
          : "滑动抢切，或说「只切红色的」。试着遮住发给 O5.5 的画面，看它下一刀怎么选。",
    position: "",
  },
  {
    id: "story",
    preset: "board",
    title: "看图讲故事",
    icon: BookOpenText,
    headline: "画一笔，听 O5.5 接着讲",
    hint: "随手画，随时插话改剧情。结束后，听 O5.5 重新讲一遍你的绘本。",
    position: "center",
  },
  {
    id: "idiom",
    preset: "chat",
    title: "成语大会",
    icon: Speech,
    headline: "你来描述，O5.5 猜成语",
    hint: "避开题面上的四个字，边说边比划。猜对一部分，就告诉它「第几个字对了」。",
    position: "",
  },
  {
    id: "flight",
    preset: "board",
    title: "开飞机",
    icon: Plane,
    headline: "看 O5.5 驾驶飞机，自主迎敌",
    hint: new URLSearchParams(location.search).get("voice") === "quiet"
      ? "观察 O5.5 如何根据战场画面连续开火。只采集战场和麦克风。"
      : "听 O5.5 边打边说，试着插话「先别开火」。只采集战场和麦克风。",
    position: "",
  },
  {
    id: "reading",
    title: "看图学英语",
    icon: BookOpen,
    headline: "选一张图，跟 O5.5 学英语",
    hint: "用中文问图里的东西怎么说，再试着跟读。",
    position: "100% 0%",
  },
] as const;

// Keep existing direct links working without adding extra cases to the handoff Gallery.
export const catalog = [
  ...featured,
  {
    id: "draw",
    title: "AI 画用户猜",
    icon: PencilLine,
    headline: "我来画，你来猜",
    hint: "观察 O5.5 能否看着画布调整下一笔。",
    position: "0% 0%",
  },
  {
    id: "chat",
    title: "自由通话",
    icon: AudioLines,
    headline: "欢迎体验实时通话，今天想聊点什么？",
    hint: "",
    position: "",
  },
  {
    id: "sales",
    title: "顶级销售",
    icon: ShoppingBag,
    headline: "随手拿件东西，听听 O5.5 怎么卖",
    hint: "换一件物品，看看它能否找到新的卖点。",
    position: "0% 100%",
  },
  {
    id: "support",
    title: "金牌客服",
    icon: Headphones,
    headline: "给客服出道难题",
    hint: "观察 O5.5 如何应对追问、打断和临时改口。",
    position: "100% 100%",
  },
] as const;
export type Card = (typeof catalog)[number];
export type Tool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};
export type SentFrame = { id: string; jpeg: string };
export interface Case {
  version: string;
  input: "audio" | "video" | "either";
  prompt: string;
  promptEn?: string;
  narrationPrompt?: string;
  narrationPromptEn?: string;
  tools?: Tool[];
  toolsEn?: Tool[];
  videoSource?: "canvas";
  create?: (
    context: SceneContext & { speechSeen: () => boolean; micActive: () => boolean },
    endSession: () => void,
    frame?: HTMLCanvasElement,
    readSentFrame?: (id?: string) => SentFrame | undefined,
  ) => Scene;
}
export type Entry = Case | null;
const modules = import.meta.glob<{ default: Entry }>("../cases/*/index.ts");
export function localizeEntry(entry: Entry): Entry {
  if (!entry || getLang() !== "en") return entry;
  return {
    ...entry,
    prompt: entry.promptEn ?? entry.prompt,
    narrationPrompt: entry.narrationPromptEn ?? entry.narrationPrompt,
    tools: entry.toolsEn ?? entry.tools,
  };
}
export async function loadCase(card: Card): Promise<Entry> {
  if (card.id === "chat")
    return { version: "base-2", input: "either", prompt: "" };
  const entry = (await modules["../cases/" + card.id + "/index.ts"]()).default;
  if (entry?.tools?.length && !entry.create)
    throw Error("当前场景缺少工具执行器。");
  return localizeEntry(entry);
}
