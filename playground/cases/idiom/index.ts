import type { Case, Tool } from "../../app/catalog";
import { Round, draw } from "./game";
import { mount } from "./view";
import prompt from "./prompt.txt?raw";
import promptEn from "./prompt.en.txt?raw";

function tool(
  name: string,
  description: string,
  field: string,
  detail: string,
): Tool {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        additionalProperties: false,
        required:
          name === "guess"
            ? ["round", "confirmed", "word", field]
            : ["round", "word", field],
        properties: {
          round: { type: "integer", description: "当前题号" },
          ...(name === "guess"
            ? {
                confirmed: {
                  type: "string",
                  description:
                    '上一猜被明确肯定的位置，如 "13"。首次、否定或只给提示时填空字符串。',
                },
              }
            : {
                next: {
                  type: "boolean",
                  description:
                    "仅当玩家在确认整句的同时明确要求下一题时填 true。",
                },
              }),
          word: {
            type: "string",
            description:
              name === "guess"
                ? "与口头猜测一致的四个位置，保留已确认字，未知用 _"
                : "玩家正在确认的上一猜原文",
          },
          [field]: { type: "string", description: detail },
        },
      },
    },
  };
}

export default {
  version: "idiom-5.2",
  input: "video",
  prompt: prompt.trim(),
  promptEn: promptEn.trim(),
  tools: [
    tool(
      "guess",
      "仅当说出具体成语或单字时展示这次猜测，可同时记录上次猜对的位置。",
      "clue",
      "给玩家看的简短线索摘要",
    ),
    tool(
      "confirm",
      "根据玩家明确的口头确认填字，适用于没有新猜测或整句答对。",
      "positions",
      "玩家明确确认的位置，数字字符串，整句为 1234",
    ),
    {
      type: "function",
      function: {
        name: "next_round",
        description:
          "通关后玩家说下一题时，调用此工具切换题卡。用当前题号，成功后才报新题。",
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["round"],
          properties: {
            round: { type: "integer", description: "刚通关的当前题号" },
          },
        },
      },
    },
  ],
  create(ctx) {
    let game = new Round(),
      live = false,
      stopped = false,
      voice = false,
      voiceAfterSpoken = false,
      event = 0;
    const seen = new Set<string>();
    const origins = new Map<string, { game: Round; attempt: number }>();
    let monitor: number | undefined;
    function notify(label: string) {
      ctx.getClient()?.sendStandaloneEvent({
        eventId: "idiom_" + ++event,
        content: `${label} round=${game.number} board=${game.board} done=${game.done}`,
      });
    }
    function advance() {
      game = new Round(game.number + 1, draw(game.target));
      voice = voiceAfterSpoken = false;
      paint();
    }
    const ui = mount(ctx.stageEl, {
      next() {
        if (!live) return;
        advance();
        notify("新题");
      },
      accept(word, positions) {
        if (!live || game.confirm(word, positions)) return;
        voice = voiceAfterSpoken = false;
        paint();
        notify("玩家点击确认第" + positions.split("").join("、") + "字");
      },
      undo() {
        if (!live || !game.canUndo) return;
        game.undo();
        voice = voiceAfterSpoken = false;
        paint();
        notify("玩家撤销了上次确认，以当前进度为准");
      },
    });
    function paint(message = "") {
      ui.paint(game, live, message);
    }
    function stop() {
      stopped = true;
      live = false;
      clearInterval(monitor);
    }
    return {
      render() {
        paint();
      },
      onReady() {
        if (stopped || live) return;
        live = true;
        // A model call alone cannot confirm in silence. O5.5 interprets the words.
        monitor = window.setInterval(() => {
          if (!ctx.micActive()) return;
          if (game.done || game.current) voice = true;
          if (game.spoken) voiceAfterSpoken = true;
        }, 50);
        paint();
        notify("新题");
      },
      onSpokenDelta(_e, text) {
        if (live && text && game.hear(text)) paint();
      },
      onSpokenEnd(e) {
        if (e.reason === "listen" || e.reason === "turn_eos")
          game.endUtterance();
      },
      onToolCallBegin(e) {
        if (live && e.tool_call_id)
          origins.set(e.tool_call_id, { game, attempt: game.history.length });
      },
      onToolCallDone(e) {
        const id = e.tool_call_id,
          client = ctx.getClient();
        if (stopped || !client || !id || seen.has(id)) return;
        seen.add(id);
        const origin = origins.get(id);
        origins.delete(id);
        const name = e.call?.name;
        let args = e.call?.arguments;
        try {
          if (typeof args === "string") args = JSON.parse(args);
        } catch {
          args = null;
        }
        let error: string | undefined;
        let ignoredFeedback = false;
        let next = false;
        if (
          !live ||
          e.error ||
          args?.round !== game.number ||
          (origin &&
            (origin.game !== game || origin.attempt !== game.history.length))
        ) {
          error = "过期或无效调用，查看当前进度。";
        } else if (name === "next_round") {
          if (!game.done) error = "本题尚未通关。";
          else if (!voice) error = "等待玩家说下一题。";
          else next = true;
        } else if (game.done) {
          error = "本题已通关，等玩家决定是否继续。";
        } else if (name === "guess") {
          // A literal pair of quotes in the string also denotes no feedback.
          const confirmed = args.confirmed === '""' ? "" : args.confirmed;
          // An ungrounded confirmation must never write a tile. The new
          // proposal can still be displayed for the player to judge.
          ignoredFeedback = !!confirmed && (!game.current || !voice);
          error = game.guess(
            args.word,
            args.clue,
            ignoredFeedback ? "" : confirmed,
          );
          voice = false;
        } else if (name === "confirm") {
          const heard =
            args.word === game.spoken && args.word !== game.current?.word;
          error = (heard ? voiceAfterSpoken : voice)
            ? game.confirm(args.word, args.positions)
            : "猜测后未检测到语音，请玩家点按确认。";
          voice = voiceAfterSpoken = false;
          next = !error && game.done && args.next === true;
        } else error = "未知工具。";
        // The tool result itself announces the new round. Avoid a duplicate event.
        if (next) advance();
        const action =
          error ||
          (next
            ? "新题已抽取，等待玩家给线索。"
            : game.done
              ? "整句已确认"
              : name === "guess"
                ? ignoredFeedback
                  ? "仅登记新猜测，忽略无依据的确认。等待玩家回应。"
                  : "已登记，等玩家确认"
                : "已填入");
        client.sendToolResult({
          toolCallId: id,
          content: JSON.stringify({ ok: !error, ...game.publicState, action }),
        });
        if (live && args?.round === game.number && !game.done) paint(error);
        else if (game.done) paint();
        return error ? { error } : { cardTitle: action };
      },
      pause() {
        stop();
        paint("通话已结束");
      },
      dispose() {
        stop();
        ui.dispose();
      },
    };
  },
} satisfies Case;
