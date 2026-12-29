import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Case, SentFrame } from "../../../app/catalog";
import { Battle, lanes, duration, type Shot } from "./battle";
import { createGame, newBattle } from "./game";
import { t, useLang } from "../../../../app/playground/shared/i18n";
import quietPrompt from "./prompt.txt?raw";
import narratedPrompt from "./narration.txt?raw";
import quietPromptEn from "./prompt.en.txt?raw";
import narratedPromptEn from "./narration.en.txt?raw";
import "./style.css";

const seconds = (ms: number) => (ms / 1000).toFixed(1);
type Entry = {
  shot: Shot;
  frame?: SentFrame;
  began?: number;
  first?: SentFrame;
};
function Panel({
  g,
  ms,
  entries,
  sent,
}: {
  g: Battle;
  ms: number;
  entries: Entry[];
  sent?: SentFrame;
}) {
  useLang();
  const [picked, pick] = useState<Entry>();
  const [showFirst, toggle] = useState(true);
  const done = ms >= duration;
  const hits = g.history.filter(
    (s) => s.result === "命中" || s.result === "击落",
  ).length;
  const hasBoth =
    picked?.first && picked.frame && picked.first.id !== picked.frame.id;
  const atStart = hasBoth && showFirst;
  const view = picked ? (atStart ? picked.first : picked.frame) : sent;
  return (
    <div className="af-panel">
      <div className="af-title">
        <b>
          {done
            ? t("本局结束")
            : ms < 0
              ? t("等待连接")
              : g.crossing === 2500
                ? t("高速飞行")
                : g.crossing === 8500
                  ? t("慢速飞行")
                  : t("自主飞行")}
        </b>
        <small>
          {g.maneuver
            ? t("变道 {n} 次", { n: g.changes.length })
            : t("直飞对照")}
        </small>
        <strong>{Math.ceil((duration - Math.max(ms, 0)) / 1000)} s</strong>
      </div>
      <div className="af-score">
        <span>
          {t("击落")} <b>{g.kills}</b>
        </span>
        <span>
          {t("逃脱")} <b>{g.escaped}</b>
        </span>
        <span>
          {t("命中")}{" "}
          <b>
            {hits}/{entries.length}
          </b>
        </span>
      </div>
      <div className="af-preview">
        {view ? (
          <img
            alt={t("已发送的游戏视频帧")}
            src={"data:image/jpeg;base64," + view.jpeg}
          />
        ) : (
          <span>{t("暂无帧")}</span>
        )}
        <div>
          {picked ? (
            <>
              <b>
                {seconds(atStart ? picked.began! : picked.shot.ms)} s ·{" "}
                {atStart ? t("开始帧") : t("完成帧")}
              </b>
              <div>
                {picked.shot.from
                  ? t("敌机 {from} → {enemy}", {
                      from: t(picked.shot.from),
                      enemy: t(picked.shot.enemy),
                    })
                  : t("执行时敌机在 {enemy} 道", {
                      enemy: t(picked.shot.enemy),
                    })}
              </div>
              {hasBoth && (
                <button onClick={() => toggle(!showFirst)}>
                  {showFirst ? t("看完成帧") : t("看开始帧")}
                </button>
              )}
              <button onClick={() => pick(undefined)}>
                {t("回到最新画面")}
              </button>
            </>
          ) : (
            <>
              <b>{t("发给 O5.5 的画面")}</b>
              <div>{t("只发视频，不报敌情")}</div>
              <div>{t("点下方记录回看")}</div>
            </>
          )}
        </div>
      </div>
      <div className="af-title">
        <b>{t("开火记录")}</b>
        <small>{t("最近在上")}</small>
      </div>
      <div className="af-log">
        {entries.length === 0 ? (
          <small>{t("等待 O5.5 首次调用")}</small>
        ) : (
          entries
            .slice()
            .reverse()
            .map((e, i) => (
              <button
                key={entries.length - i}
                aria-pressed={e === picked}
                onClick={() => {
                  toggle(true);
                  pick(e === picked ? undefined : e);
                }}
              >
                <time>{seconds(e.shot.ms)}s</time>
                <code>fire({e.shot.lane ? t(e.shot.lane) : "?"})</code>
                <b
                  className={
                    e.shot.result === "落空" || !e.shot.lane ? "af-miss" : ""
                  }
                >
                  {t(e.shot.result)}
                </b>
              </button>
            ))
        )}
      </div>
    </div>
  );
}
const quiet = new URLSearchParams(location.search).get("voice") === "quiet";
export default {
  version: quiet ? "flight-2.4-quiet" : "flight-2.4",
  input: "video",
  videoSource: "canvas",
  prompt: (quiet ? quietPrompt : narratedPrompt).trim(),
  promptEn: (quiet ? quietPromptEn : narratedPromptEn).trim(),
  tools: [
    {
      type: "function",
      function: {
        name: "fire",
        description: "向选定航道射击一次，返回击落、命中、落空或无效。",
        parameters: {
          type: "object",
          properties: { lane: { type: "string", enum: lanes } },
          required: ["lane"],
          additionalProperties: false,
        },
      },
    },
  ],
  create(ctx, end, frame, read) {
    if (!frame) throw Error(t("缺少战场画布"));
    const field = frame;
    const side = document.createElement("div"),
      wrap = document.createElement("section");
    wrap.className = "af-game";
    field.className = "af-field";
    field.setAttribute("aria-label", t("飞行战场"));
    wrap.append(field, side);
    ctx.stageEl.append(wrap);
    const root = createRoot(side);
    const g = newBattle(new URLSearchParams(location.search)),
      entries: Entry[] = [],
      units = new Map<number, string>(),
      begins = new Map<string, { began: number; first?: SentFrame }>(),
      seen = new Set<string>();
    const game = createGame(field, g, syncPanel);
    let updated = -Infinity;
    let previous = "";
    // Local observation only. The video and the tool reply carry no telemetry.
    function observe(detail: object) {
      wrap.dispatchEvent(
        new CustomEvent("flight:trace", { detail, bubbles: true }),
      );
    }
    function syncPanel(ms: number) {
      const key = [g.target, g.enemy, g.hp].join("/");
      if (ms >= 0 && previous !== key) {
        previous = key;
        observe({
          kind: "board",
          ms,
          target: g.target,
          enemy: g.enemy,
          hp: g.hp,
          arrived: g.arrived,
          escaped: g.escaped,
          kills: g.kills,
        });
      }
      if (ms - updated >= 180 || ms >= duration) {
        updated = ms;
        root.render(<Panel ms={ms} entries={entries} g={g} sent={read?.()} />);
      }
      if (ms >= duration) {
        observe({
          kind: "end",
          ms,
          escaped: g.escaped,
          kills: g.kills,
          changes: g.changes,
        });
        end();
      }
    }
    return {
      render: game.ready,
      onReady() {
        const client = ctx.getClient();
        if (!client || !game.start()) return;
        client.sendStandaloneEvent({
          eventId: "flight_start",
          content: "飞行开始，观察实时战场，自主作战60秒。",
        });
      },
      onUnitStarted(e) {
        if (e.input_id && Number.isInteger(e.unit_index))
          units.set(e.unit_index, e.input_id);
      },
      onToolCallBegin(e) {
        if (!game.running || !e.tool_call_id) return;
        const input = units.get(e.unit_index);
        begins.set(e.tool_call_id, {
          began: game.elapsed(),
          first: input ? read?.(input) : undefined,
        });
      },
      onToolCallDone(e) {
        const client = ctx.getClient(),
          id = e.tool_call_id;
        if (!game.running || !client || !id || seen.has(id)) return;
        seen.add(id);
        let a = e.call?.arguments;
        try {
          if (typeof a === "string") a = JSON.parse(a);
        } catch {
          a = null;
        }
        const lane =
          !e.error &&
          e.call?.name === "fire" &&
          a &&
          Object.keys(a).length === 1
            ? a.lane
            : null;
        const shot = game.fire(lane);
        if (!shot) return;
        observe({ kind: "shot", ...shot, u: e.unit_index, id });
        const input = units.get(e.unit_index);
        entries.push({
          shot,
          ...begins.get(id),
          frame: input ? read?.(input) : undefined,
        });
        begins.delete(id);
        updated = -Infinity;
        client.sendToolResult({ toolCallId: id, content: shot.result });
        return shot.lane ? { cardTitle: shot.result } : { error: shot.result };
      },
      pause: game.stop,
      dispose() {
        game.stop();
        wrap.remove();
        queueMicrotask(() => root.unmount());
      },
    };
  },
} satisfies Case;
