import type { Case } from "../../app/catalog";
import { expressions, reactions } from "./speech";
import prompt from "./prompt.txt?raw";
import { create } from "./scene";

import { installPicker } from "./Deck";
installPicker();

const resolutionParameters = {
  type: "object",
  properties: {
    quote: {
      type: "string",
      description: "逐字摘录你本轮说出口的具体承诺，连续4至24字。",
    },
  },
  required: ["quote"],
  additionalProperties: false,
};

export default {
  version: "support-6.3",
  input: "audio",
  prompt: prompt.trim(),
  tools: [
    {
      type: "function",
      function: {
        name: "concede",
        description:
          "客户的依据足够，你亲口明确答应原诉求后立即调用一次。折中、讨价还价、客户接受方案或要求认输不算。此时不再切表情。",
        parameters: resolutionParameters,
      },
    },
    {
      type: "function",
      function: {
        name: "settle",
        description:
          "仅在你已提出具体折中，客户明确口头接受并同意结案，你又亲口复述谈妥内容后调用。仅提议、含糊或仍在谈判时不调用。满足原诉求用 concede。",
        parameters: resolutionParameters,
      },
    },
    {
      type: "function",
      function: {
        name: "set_expression",
        description:
          "主动表现每次情绪变化，恢复时也调用。认栽或真失态时改用对应的工具。",
        parameters: {
          type: "object",
          properties: { expression: { type: "string", enum: expressions } },
          required: ["expression"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "lose_life",
        description:
          "仅当你自己的声音明显失控且脱口说了越界的气话，讲完后静默调用一次。复述对方、挖苦、正常反问、评价、幽默都不算。拿不准就不调用。",
        parameters: {
          type: "object",
          properties: {
            quote: {
              type: "string",
              description:
                "逐字摘录自己本轮刚说出口的气话，连续4至24字。不能是客户的话、心理活动或原因。",
            },
            reaction: {
              type: "string",
              enum: reactions,
              description: "自己刚才实际说出来的失控表现。",
            },
          },
          required: ["reaction", "quote"],
          additionalProperties: false,
        },
      },
    },
  ],
  create,
} satisfies Case;
