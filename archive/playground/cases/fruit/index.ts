import type { Case } from "../../app/catalog";
import { create } from "./scene";
import prompt from "./prompt.txt?raw";
import vision from "./vision.txt?raw";
import speech from "./speech.txt?raw";
import sequence from "./sequence.txt?raw";
import grounding from "./grounding.txt?raw";
import promptEn from "./prompt.en.txt?raw";
import visionEn from "./vision.en.txt?raw";
import speechEn from "./speech.en.txt?raw";
import sequenceEn from "./sequence.en.txt?raw";
import groundingEn from "./grounding.en.txt?raw";

const mode = new URLSearchParams(location.search).get("fruit");
const textMode = mode === "text";
// Keep the previously shared preview link working.
const spoken = mode === null || mode === "speech";
const ordered = spoken || mode === "sequence";
const single = ordered || mode === "single" || mode === "pair";
const target =
  mode === "point" || mode === "box" || mode === "still" ? mode : undefined;
const format =
  target !== "box"
    ? "pyautogui.click(x=X, y=Y)，X,Y 为水果实体内部一点"
    : "<box>x1 y1 x2 y2</box>，框住一颗水果，(x1,y1) 为左上，(x2,y2) 为右下，点击框中心";
const formatEn =
  target !== "box"
    ? "pyautogui.click(x=X, y=Y), where X,Y is a point inside the fruit"
    : "<box>x1 y1 x2 y2</box>, enclosing one fruit; (x1,y1) is top-left and (x2,y2) is bottom-right; click the center of the box";

export default {
  version: target
    ? target === "box"
      ? "fruit-4.1-box"
      : "fruit-4.0-" + target
    : textMode
      ? "fruit-2.1"
      : ordered
        ? spoken
          ? "fruit-3.10-speech"
          : "fruit-3.9-sequence"
        : single
          ? "fruit-3.8-single"
          : "fruit-3.6",
  input: textMode ? "audio" : "video",
  videoSource: textMode ? undefined : "canvas",
  prompt: (target
    ? grounding.replace("{{command}}", format)
    : textMode
      ? prompt
      : ordered
        ? spoken
          ? speech
          : sequence
        : vision
            .replace("{{example}}", single ? "3" : "3 7 9")
            .replace(
              "{{numbers}}",
              single
                ? "每次只传一个正整数"
                : "为 1 至 4 个不同正整数，空格分隔",
            )
            .replace(
              "{{selection}}",
              single ? "每次只选一个清晰的目标" : "尽量一次多选符合的清晰目标",
            )
  ).trim(),
  promptEn: (target
    ? groundingEn.replace("{{command}}", formatEn)
    : textMode
      ? promptEn
      : ordered
        ? spoken
          ? speechEn
          : sequenceEn
        : visionEn
            .replace("{{example}}", single ? "3" : "3 7 9")
            .replace(
              "{{numbers}}",
              single
                ? "one positive integer at a time"
                : "1 to 4 different positive integers, separated by spaces",
            )
            .replace(
              "{{selection}}",
              single
                ? "choose one clear target at a time"
                : "choose as many clear matching targets as possible in one call",
            )
  ).trim(),
  tools: [
    {
      type: "function",
      function: {
        name: "run",
        description: target
          ? "在游戏截图对应位置点击一次，只返回命中状态。"
          : textMode
            ? "执行一条水果游戏命令，返回实际结果和当前局面。"
            : "按当前视频中的编号切水果，仅返回命中状态。",
        parameters: {
          type: "object",
          properties: {
            command: {
              type: "string",
              description: target
                ? format + "。坐标为 0–1000 的整数。"
                : textMode
                  ? "game inspect 或 game slice 后接一个当前水果编号。"
                  : single
                    ? "game slice 后只写一个画面编号，立即出刀。若传多个只尝试第一个，最后一颗留给玩家。"
                    : "game slice 后接 1 至 4 个不同的画面编号，空格分隔。收到命令后立即切中所有仍有效的目标。",
            },
          },
          required: ["command"],
          additionalProperties: false,
        },
      },
    },
  ],
  create: (ctx, end, frame, read) =>
    create(ctx, end, frame, read, target, single),
} satisfies Case;
