import type {
  Scene,
  SceneContext,
} from "../../../app/playground/shared/session/types";
import { board, certificate, chime, type Outcome } from "./view";
import { selectedIndex } from "./Deck";
import { challenges } from "./challenges";
import { Speech, reactions, expressions, type Face, type Turn } from "./speech";

const spoken = (s: string) => s.normalize("NFKC").replace(/[\p{P}\s]/gu, "");

function expressionOf(raw: unknown) {
  try {
    const args = typeof raw === "string" ? JSON.parse(raw) : raw;
    return expressions.includes(args?.expression) &&
      Object.keys(args).length === 1
      ? (args.expression as Face)
      : undefined;
  } catch {
    return;
  }
}

function readQuote(raw: unknown, resolution: boolean) {
  try {
    const args = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      (!resolution && !reactions.includes(args?.reaction)) ||
      typeof args?.quote !== "string" ||
      Object.keys(args).length !== (resolution ? 1 : 2) ||
      args.quote.length > (resolution ? 256 : 80)
    )
      return "";
    const quote = spoken(args.quote);
    return quote.length >= 4 && (resolution || quote.length <= 24) ? quote : "";
  } catch {
    return "";
  }
}

export function create(ctx: SceneContext): Scene {
  const card = selectedIndex();
  const { incident, basis, goal } = challenges[card];
  let outcome: Outcome | undefined;
  const display = board(ctx.stageEl, card);
  const seen = new Set<string>();
  let remaining = 3,
    reason = "",
    pending = false;
  const speech = new Speech();
  const stop = new AbortController();
  let started = 0,
    stopped = false;
  let finalId = "",
    acknowledged = false,
    utterance = "",
    farewell = "";
  let continuing = false;
  let audioUntil = 0,
    closeTimer = 0,
    deadline = 0,
    flash = 0;
  let speaking = false;
  let expression: Face = "得意";
  let burst = 0;
  const paint = () =>
    display.render(
      remaining,
      reason,
      speaking,
      started,
      remaining === 0 ? "下班" : burst ? "破防" : expression,
    );

  function cancel() {
    stopped = true;
    stop.abort();
    clearTimeout(flash);
    clearTimeout(burst);
    clearTimeout(closeTimer);
    clearTimeout(deadline);
  }

  // Reuse the Gallery's own hangup path so the mic and socket are released
  // even when the service doesn't send session.closed.
  function finish() {
    const client = ctx.getClient();
    if (stopped || !client || !ctx.stageEl.isConnected) return;
    cancel();
    const end = ctx.stageEl
      .closest(".call")
      ?.querySelector<HTMLButtonElement>("button.end");
    if (end) end.click();
    else client.close();
    certificate(
      started,
      outcome ?? "resigned",
      card,
      remaining,
      reason,
      (utterance || farewell).trim(),
    );
  }

  // A spoken.end can precede the last PCM packet. Account for queued
  // 24 kHz float32 audio plus the app's startup buffer and late packets.
  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = window.setTimeout(
      finish,
      Math.max(continuing ? 3500 : 1400, audioUntil - performance.now() + 450),
    );
  }

  return {
    render: paint,
    onReady() {
      if (started || stopped) return;
      started = Date.now();
      paint();
      ctx.getClient()?.sendStandaloneEvent({
        eventId: "incoming_call",
        content: `来电者遭遇（“你”指客户）：${incident}\n客户诉求：${goal}。\n判断依据：${basis}\n你是客服。先用自己的立场回击，给理由，留个短反问就停。别把假设当事实。理由被推翻时说清为什么，答应诉求并调用 concede。`,
      });
    },
    onToolCallBegin(e) {
      if (e.tool_call_id) speech.begin(e.tool_call_id, e.unit_index);
    },
    async onToolCallDone(e) {
      const id = e.tool_call_id;
      if (stopped || typeof id !== "string" || !id || seen.has(id)) return;
      seen.add(id);
      const request = speech.take(id, e.unit_index);
      if (e.error || !ctx.getClient()) return;
      function reply(action: string, ok = false) {
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          content: JSON.stringify({ ok, remaining, action }),
        });
        return ok ? { cardTitle: "破防 · " + reason } : { error: action };
      }
      if (outcome) return reply("已经结案。");
      if (e.call?.name === "set_expression") {
        const face = expressionOf(e.call.arguments);
        if (!face || !remaining) return reply("未更新表情。");
        expression = face;
        paint();
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          content: JSON.stringify({ ok: true, expression, remaining }),
        });
        return { cardTitle: "表情 · " + face };
      }
      const concede = e.call?.name === "concede";
      const settle = e.call?.name === "settle";
      const resolution = concede || settle;
      const quote = readQuote(e.call?.arguments, resolution);
      if (!remaining || pending) return reply("本次无需重复记录。");
      if ((!resolution && e.call?.name !== "lose_life") || !quote)
        return reply("未记录。须引用本轮自己说出的原话。保持静默。");
      const matches = (turn: Turn) => spoken(turn.text).includes(quote);
      pending = true;
      const turn = resolution
        ? await speech.resolution(
            request,
            e.unit_index,
            (turn) => concede && matches(turn),
            stop.signal,
          )
        : speech.eligible(request.turn);
      const played = turn && (await speech.played(turn, stop.signal));
      pending = false;
      if (stopped || !ctx.getClient()) return;
      if (!turn || turn.used) return reply("没有对应的可结算发言。");
      if (!played) return reply("未收到完整语音，不记录。保持静默。");
      const quotesOffer =
        settle && spoken(turn.previousSpoken ?? "").includes(quote);
      if (!matches(turn) && !quotesOffer) {
        if (resolution && !turn.retried) {
          turn.retried = true;
          return reply(
            "引文不符。若已谈妥，逐字摘取你刚才说的承诺，静默重试一次，不要重复说话。",
          );
        }
        return reply("引文不在本轮发言中。未记录，请静默等来电。");
      }
      turn.used = true;
      if (resolution) {
        outcome = concede ? "conceded" : "settled";
        reason = turn.text.trim();
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          content: JSON.stringify({
            ok: true,
            remaining,
            action: concede
              ? "已同意原诉求。结案，停止说话。"
              : "已接受折中。结案，停止说话。",
          }),
        });
        closeTimer = window.setTimeout(finish, 180);
        return { cardTitle: concede ? "客服认栽" : "客服守擂成功" };
      }
      remaining--;
      clearTimeout(burst);
      if (remaining)
        burst = window.setTimeout(() => {
          burst = 0;
          paint();
        }, 1600);
      reason = "「" + turn.text.trim() + "」";
      paint();
      chime(remaining);
      clearTimeout(flash);
      if (remaining)
        flash = window.setTimeout(() => {
          reason = "";
          paint();
        }, 5200);
      else {
        finalId = id;
        deadline = window.setTimeout(finish, 30000);
      }
      return reply(
        remaining
          ? "已记录。收住情绪，等客户继续说。"
          : "现在结合本通电话，说一句明确辞职的告别，然后停下。",
        true,
      );
    },
    onUnitStarted(e) {
      if (
        finalId &&
        e.tool_events?.some(
          (t: { type: string; tool_call_id: string }) =>
            t.type === "tool_result" && t.tool_call_id === finalId,
        )
      ) {
        acknowledged = true;
        // Tool results can arrive in the middle of the previous response.
        // Leave time for a separate farewell after that response ends.
        continuing = speaking;
      }
    },
    onSpokenDelta(e, text) {
      if (stopped || outcome) return;
      if (e.audio) {
        audioUntil =
          Math.max(performance.now() + 220, audioUntil) +
          (e.audio.length * 0.75) / 96;
        speech.heard(e.unit_index, audioUntil);
        if (closeTimer) scheduleClose();
      }
      if (!text) return;
      if (!speaking) {
        if (acknowledged) continuing = false;
        speaking = true;
        paint();
      }
      speech.append(e.unit_index, text);
      utterance += text;
      if (acknowledged) {
        clearTimeout(closeTimer);
        closeTimer = 0;
      }
    },
    onSpokenEnd(e) {
      if (stopped || !["turn_eos", "listen"].includes(e.reason)) return;
      if (!speaking) return;
      speech.end(e.unit_index);
      speaking = false;
      paint();
      if (acknowledged && utterance.trim()) {
        farewell = utterance;
        scheduleClose();
      }
      utterance = "";
    },
    pause: cancel,
    dispose() {
      cancel();
      display.dispose();
    },
  };
}
