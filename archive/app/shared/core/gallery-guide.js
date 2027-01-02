import { t } from "./i18n.js";
import { escapeHtml } from "./ui-utils.js";

// One concise set of instructions and examples for every screen size.
const guides = {
  board: {
    steps: [
      "开麦，先说要展示什么。",
      "等 O5.5 回应，再描述物体。",
      "提到的物体会依次出现在画板上。",
    ],
    examples: [
      "我来讲一个森林里的故事，请把故事中出现的动物依次展示出来。",
      "我来描述一下我的房间，请把提到的家具和物品依次展示出来。",
    ],
  },
  rejection: {
    steps: [
      "开麦后，你先说一句话。",
      "让朋友说话，再由你接着说。",
      "查看说话人卡片与高亮变化。",
    ],
    examples: ["O5.5，我来啦。", "你好，聊聊今天的安排。"],
  },
  subagent: {
    steps: [
      "开麦，说清任务目标与要求。",
      "需要时，添加参考文件。",
      "在任务工作区查看执行进度与结果。",
    ],
    examples: ["帮我算 128 × 37。", "列一份三天旅行清单。"],
  },
  standalone: {
    steps: [
      "开麦，等会话就绪。",
      "输入消息，也可选择预设内容。",
      "按 Enter 发送，查看回执。",
    ],
    examples: ["快递已到门口。", "现在是下午三点半。"],
  },
};

/** Static, escaped UI copy shared by the legacy scenes and React Gallery scenes. */
export function galleryGuideHtml(mode) {
  const guide = guides[mode];
  if (!guide) return "";
  const text = (value) => escapeHtml(t(value));
  const exampleLabel = mode === "standalone" ? "试着发送" : "试着这样说";
  return `<section class="gallery-guide" aria-label="${text("玩法指南")}">
    <header class="guide-heading"><h2>${text("玩法指南")}</h2></header>
    <ol class="guide-steps">${guide.steps.map((step, index) => `<li><span class="guide-step-number" aria-hidden="true">${index + 1}</span><strong>${text(step)}</strong></li>`).join("")}</ol>
    <div class="guide-example"><span>${text(exampleLabel)}</span><ul>${guide.examples.map((example) => `<li><blockquote>${text(example)}</blockquote></li>`).join("")}</ul></div>
  </section>`;
}
