import { createRoot } from "react-dom/client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Terminal,
  Timer,
  Volume2,
  VolumeX,
  X,
  Swords,
  Eye,
  EyeOff,
  Hand,
  Mic,
  ChevronRight,
} from "lucide-react";
import type { SentFrame } from "../../app/catalog";
import type {
  Scene,
  SceneContext,
} from "../../../app/playground/shared/session/types";
import { t, useLang } from "../../../app/playground/shared/i18n";
import { Orchard, duration, type Grounding } from "./game";
import { animate, swoosh } from "./render";
import "./style.css";

type BoardProps = {
  game: Orchard;
  ms: number;
  elapsed: () => number;
  frame?: HTMLCanvasElement;
  sent?: SentFrame;
  evidence: Map<number, SentFrame>;
};
function frameName(id: string) {
  const match = /^input_(\d+)$/.exec(id);
  return match
    ? t("第 {n} 帧", { n: Number(match[1]) + 1 })
    : t("视频帧");
}
function Board({ game, ms, elapsed, frame, sent, evidence }: BoardProps) {
  useLang();
  const log = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [open, show] = useState(false),
    [sound, setSound] = useState(true);
  const [review, setReview] = useState<number | null>(null);
  const [covered, setCovered] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const over = ms >= duration;
  const history = game.history;
  const last = history.at(-1);
  const effect = game.effects.at(-1);
  const lastFrame = evidence.get(history.length - 1);
  useLayoutEffect(() => {
    const list = log.current;
    if (!open || !list) return;
    if (review !== null) {
      const row = list.children[review] as HTMLDetailsElement | undefined;
      if (row) {
        row.open = true;
        row.scrollIntoView({ block: "start" });
      }
      setReview(null);
    } else if (!list.querySelector("details[open]"))
      list.scrollTop = list.scrollHeight;
  }, [open, history.length, review]);
  useEffect(() => {
    if (!over) return animate(canvas.current!, game, elapsed, frame);
  }, [game, elapsed, over, frame]);
  useEffect(() => {
    if (!over && window.AudioContext) audio.current = new AudioContext();
    return () => {
      void audio.current?.close();
      audio.current = null;
    };
  }, [over]);
  useEffect(() => {
    if (effect && sound && audio.current) swoosh(audio.current);
  }, [effect]);
  const time = Math.ceil((duration - ms) / 1000);
  return (
    <div className={"fruit-game" + (frame ? " fruit-duo" : "")}>
      <div className="fruit-arena">
        <canvas
          ref={canvas}
          className="fruit-field"
          role="img"
          aria-label={
            frame
              ? t("和 O5.5 一起切水果，点按或滑动切一个")
              : t("O5.5 自主切水果游戏画面")
          }
        />
        <div className="fruit-top">
          <div className="fruit-score">
            <div>
              <Swords />
              <span key={game.score}>
                {t("{n} 分", { n: game.score })}
              </span>
            </div>
            <b>
              {frame
                ? t("O5.5 · {n} 个", { n: game.cuts })
                : t("已切 {n} 个", { n: game.cuts })}
            </b>
          </div>
          {frame && (
            <div className="fruit-player">
              <strong>{t("{n} 分", { n: game.playerScore })}</strong>
              <b>{t("你 · {n} 个", { n: game.playerCuts })}</b>
            </div>
          )}
          <div className={"fruit-clock" + (time <= 10 ? " rush" : "")}>
            <Timer />
            {ms < 0 ? t("准备") : time}
          </div>
          <div className="fruit-tools">
            {!over && (
              <button
                aria-label={
                  sound ? t("关闭切割音效") : t("开启切割音效")
                }
                onClick={() => {
                  if (!sound) void audio.current?.resume();
                  setSound(!sound);
                }}
              >
                {sound ? <Volume2 /> : <VolumeX />}
              </button>
            )}
            <button
              aria-label={t("命令记录")}
              aria-expanded={open}
              onClick={() => show(!open)}
            >
              {open ? <X /> : <Terminal />}
            </button>
          </div>
        </div>
        {ms < 0 && <div className="fruit-wait">{t("正在连接 O5.5…")}</div>}
        {over && (
          <div className="fruit-done">
            <b>{t("本局结束")}</b>
            <strong>
              {frame && "O5.5 "}
              {t("{n} 分", { n: game.score })}
            </strong>
            {frame && (
              <b>
                {t("你切中 {n} 个 · {m} 分", {
                  n: game.playerCuts,
                  m: game.playerScore,
                })}
              </b>
            )}
            <span>
              {t("O5.5 切中 {n} 个水果 · 调用 {m} 次", {
                n: game.cuts,
                m: history.length,
              })}
            </span>
          </div>
        )}
        {open && (
          <div className="fruit-panel">
            <div>
              {t("O5.5 的命令记录 · {n} 次", { n: history.length })}
            </div>
            <div className="fruit-log" ref={log}>
              {!history.length && t("等待第一条命令")}
              {history.map((r, i) => (
                <details className="fruit-entry" key={i}>
                  <summary>
                    <code>{r.command || t("参数异常")}</code>
                    <time>{(r.ms / 1000).toFixed(1)}s</time>
                    <span>{r.result}</span>
                  </summary>
                  {game.single && r.hit.length > 0 && (
                    <div>
                      {t("实际切中 · {ids}", {
                        ids: r.hit
                          .map((f) => t("{n} 号", { n: f.id }))
                          .join(t("、")),
                      })}
                    </div>
                  )}
                  {frame && (
                    <div>
                      {t("工具回执 · {receipt}", { receipt: r.receipt })}
                    </div>
                  )}
                  {frame && evidence.has(i) && (
                    <figure>
                      <figcaption>
                        {t("命令完成所在轮次的输入 · {frame}", {
                          frame: frameName(evidence.get(i)!.id),
                        })}
                      </figcaption>
                      <div className="fruit-proof">
                        <img
                          loading="lazy"
                          src={
                            "data:image/jpeg;base64," + evidence.get(i)!.jpeg
                          }
                          alt={t("该轮实际上传画面")}
                        />
                        {r.aim && (
                          <svg
                            viewBox="0 0 1000 1000"
                            preserveAspectRatio="none"
                            aria-label={t("O5.5 预测位置")}
                          >
                            {r.aim.box && (
                              <rect
                                x={r.aim.box[0]}
                                y={r.aim.box[1]}
                                width={r.aim.box[2] - r.aim.box[0]}
                                height={r.aim.box[3] - r.aim.box[1]}
                              />
                            )}
                            <path
                              d={`M${r.aim.x - 36} ${r.aim.y}h72 M${r.aim.x} ${r.aim.y - 36}v72`}
                            />
                          </svg>
                        )}
                      </div>
                    </figure>
                  )}
                  {frame && r.state ? t("仅本地可见 · ") : ""}
                  {r.state}
                </details>
              ))}
            </div>
          </div>
        )}
      </div>
      {frame && (
        <section
          className="fruit-feed"
          aria-label={t("O5.5 的实时输入与操作")}
        >
          <div className="fruit-feed-head">
            <strong>
              <Eye size={19} /> {t("O5.5 的视野")}
            </strong>
            <span>{sent ? frameName(sent.id) : t("等待画面")}</span>
          </div>
          <div className="fruit-view">
            {sent ? (
              <img
                alt={t("最近发给 O5.5 的游戏画面")}
                src={"data:image/jpeg;base64," + sent.jpeg}
              />
            ) : (
              t("准备视频…")
            )}
          </div>
          <div className="fruit-source">
            {game.grounding
              ? game.grounding === "still"
                ? t("无编号 · 定点对照。水果会更换，十字为 O5.5 预测落点。")
                : game.grounding === "point"
                  ? t("无编号 · O5.5 直接点选。十字为预测落点，不追踪。")
                  : t("无编号 · O5.5 预测框。点击框中心，不追踪。")
              : game.single
                ? t("O5.5 看图读号，每次只切一个，最后一个留给你。")
                : t("实时发送游戏画面和语音，O5.5 从画面读编号。工具不提供水果清单。")}
          </div>
          {!over && (
            <button
              className="fruit-cover"
              aria-pressed={covered}
              disabled={ms < 0}
              onClick={() => {
                game.covered = !game.covered;
                setCovered(game.covered);
              }}
            >
              {covered ? <Eye size={17} /> : <EyeOff size={17} />}
              {covered ? t("恢复画面") : t("遮住 O5.5 的画面")}
            </button>
          )}
          <div className="fruit-action">
            <div>
              <Terminal size={16} /> {t("O5.5 的命令")}{" "}
              <span>{t("{n} 次", { n: history.length })}</span>
            </div>
            <button
              className="fruit-replay"
              disabled={!last}
              aria-label={t("回看这次命令的输入和回执")}
              onClick={() => {
                setReview(history.length - 1);
                show(true);
              }}
            >
              <code>{last?.command || t("等待出刀…")}</code>
              {last && <ChevronRight size={18} />}
            </button>
            {lastFrame && (
              <small>
                {t("回看本轮输入 · {frame}", {
                  frame: frameName(lastFrame.id),
                })}
              </small>
            )}
            <div>
              {t("工具回执")} <b>{last?.receipt ?? "—"}</b>
            </div>
          </div>
          <div className="fruit-tips">
            <div>
              <Hand size={17} /> {t("点按或滑动，抢先切一个")}
            </div>
            <div>
              <Mic size={17} /> {t("试试说「香蕉留给我」")}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
export function create(
  ctx: SceneContext,
  endSession: () => void,
  frame?: HTMLCanvasElement,
  readSentFrame?: (id?: string) => SentFrame | undefined,
  grounding?: Grounding,
  single = false,
): Scene {
  const root = createRoot(ctx.stageEl);
  const seen = new Set<string>();
  const game = new Orchard(!!frame, grounding, single);
  const units = new Map<number, string>();
  const evidence = new Map<number, SentFrame>();
  let sent: SentFrame | undefined;
  let start: number | undefined;
  let timer = 0;
  let stopped = false;
  const elapsed = () =>
    start === undefined ? -1 : Math.min(duration, performance.now() - start);
  function paint() {
    if (stopped) return;
    const ms = elapsed();
    game.advance(ms);
    sent = readSentFrame?.() ?? sent;
    root.render(
      <Board
        game={game}
        ms={ms}
        elapsed={elapsed}
        frame={frame}
        sent={sent}
        evidence={evidence}
      />,
    );
    if (ms >= duration) {
      stop();
      endSession();
    }
  }
  function stop() {
    stopped = true;
    window.clearInterval(timer);
  }
  return {
    render: paint,
    onReady() {
      const client = ctx.getClient();
      if (!client || stopped || start !== undefined) return;
      start = performance.now();
      // Only the board clock runs on a timer. No GO events or retries.
      timer = window.setInterval(paint, 150);
      client.sendStandaloneEvent({
        eventId: "fruit_start",
        content: "AI 切水果开局，限时60秒。请自主开始游戏。",
      });
      paint();
    },
    onUnitStarted(e) {
      if (frame && e.input_id && Number.isInteger(e.unit_index))
        units.set(e.unit_index, e.input_id);
    },
    onToolCallDone(e) {
      const client = ctx.getClient();
      const id = e.tool_call_id;
      if (!client || stopped || start === undefined || !id || seen.has(id))
        return;
      seen.add(id);
      let args = e.call?.arguments;
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          args = null;
        }
      }
      const valid =
        !e.error &&
        e.call?.name === "run" &&
        args &&
        Object.keys(args).length === 1;
      const input = units.get(e.unit_index);
      const matched = input && readSentFrame?.(input);
      if (matched) evidence.set(game.history.length, matched);
      const { ok, entry, content } = game.run(
        valid ? args.command : null,
        elapsed(),
      );
      client.sendToolResult({ toolCallId: id, content });
      paint();
      return ok ? { cardTitle: entry.result } : { error: entry.result };
    },
    pause: stop,
    dispose() {
      stop();
      queueMicrotask(() => root.unmount());
    },
  };
}
