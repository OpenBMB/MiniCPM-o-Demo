import { Deck } from "./Deck";
import { challenges } from "./challenges";
import { Operator } from "./Operator";
import type { Face } from "./speech";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Heart, HeartCrack, PhoneCall, Clock3 } from "lucide-react";
import { t, useLang } from "../../../app/playground/shared/i18n";
import "./support.css";

function duration(start: number) {
  const sec = start ? Math.floor((Date.now() - start) / 1000) : 0;
  return [Math.floor(sec / 60), sec % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function Clock({ start }: { start: number }) {
  const [value, set] = useState("00:00");
  useEffect(() => {
    if (!start) return;
    const timer = setInterval(() => set(duration(start)), 1000);
    return () => clearInterval(timer);
  }, [start]);
  return (
    <span>
      <Clock3 />
      {value}
    </span>
  );
}

const labels = {
  得意: "胜券在握",
  心虚: "有点心虚",
  微笑: "职业微笑",
  疑惑: "满头问号",
  震惊: "大受震撼",
  无语: "一时语塞",
  憋笑: "努力憋笑",
  强撑: "强颜欢笑",
  破防: "绷不住了",
  下班: "正式下班",
};
const moods = [
  "正在交辞职信",
  "再破防一次就辞职",
  "金牌快保不住了",
  "金牌客服 · 保持冷静",
];

function BoardView({
  n,
  reason,
  talking,
  start,
  face,
  card,
}: {
  n: number;
  reason: string;
  talking: boolean;
  start: number;
  face: Face;
  card: number;
}) {
  useLang();
  return (
    <div className="sc-play">
      <div className="sc-board" data-lives={n} data-face={face}>
        <div className="sc-top">
          <span>
            <i className={start ? "sc-live" : ""} />
            {t("工号 10086")}
          </span>
          <Clock start={start} />
        </div>
        <Operator face={face} talking={talking} />
        <div
          className="sc-hearts"
          role="img"
          aria-label={t("剩余 {n} 条命", { n })}
        >
          {[1, 2, 3].map((i) =>
            i <= n ? (
              <Heart key={i} fill="currentColor" />
            ) : (
              <HeartCrack key={i} className="sc-lost" />
            ),
          )}
        </div>
        <div aria-live="polite">
          <strong>{t(labels[face])}</strong>
          <div key={n} className="sc-note">
            {reason ? (
              <>
                <b>{t("破防 −1")}</b>
                {reason}
              </>
            ) : (
              t(moods[n])
            )}
          </div>
        </div>
      </div>
      <Deck card={card} />
    </div>
  );
}

export function board(el: HTMLElement, card: number) {
  const root = createRoot(el);
  return {
    render(
      n: number,
      reason: string,
      talking: boolean,
      start: number,
      face: Face,
    ) {
      root.render(
        <BoardView
          n={n}
          reason={reason}
          talking={talking}
          start={start}
          face={face}
          card={card}
        />,
      );
    },
    dispose() {
      queueMicrotask(() => root.unmount());
    },
  };
}

// Only keep the result on screen for this visit. No transcript is persisted.
export type Outcome = "resigned" | "settled" | "conceded";

function outcomeCopy(outcome: Outcome) {
  return {
    resigned: [t("离职证明"), t("你赢了"), t("第 3 次破防")],
    conceded: [t("客服认栽"), t("你赢了"), t("客服亲口答应")],
    settled: [t("客服守擂成功"), t("已和解"), t("你接受了折中方案")],
  }[outcome];
}

function Certificate({
  dialog,
  start,
  outcome,
  card,
  remaining,
  reason,
  farewell,
  close,
}: {
  dialog: HTMLDialogElement;
  start: number;
  outcome: Outcome;
  card: number;
  remaining: number;
  reason: string;
  farewell: string;
  close: () => void;
}) {
  useLang();
  const [title, stamp, caption] = outcomeCopy(outcome);
  useEffect(() => {
    dialog.setAttribute("aria-label", title);
  }, [dialog, title]);
  const elapsed = duration(start);
  return (
    <article>
      <div className="sc-stamp">{stamp}</div>
      <h2>{title}</h2>
      <small>
        {t("{challengeTitle} · {elapsed} · 余 {remaining} 颗心", {
          challengeTitle: t(challenges[card].title),
          elapsed,
          remaining,
        })}
      </small>
      <p>{caption}</p>
      <strong>{reason}</strong>
      {outcome === "resigned" && farewell && (
        <>
          <p>{t("最后的话")}</p>
          <blockquote>{farewell}</blockquote>
        </>
      )}
      <div className="sc-disclaimer">{t("虚构客诉 · 不涉及实际交易")}</div>
      <button className="primary" onClick={close}>
        <PhoneCall />
        {t("返回接线台")}
      </button>
    </article>
  );
}

export function certificate(
  start: number,
  outcome: Outcome,
  card: number,
  remaining: number,
  reason: string,
  farewell: string,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "sc-certificate";
  dialog.setAttribute("aria-label", outcomeCopy(outcome)[0]);
  dialog.dataset.outcome = outcome;
  document.body.append(dialog);
  const root = createRoot(dialog);
  const close = () => dialog.close();
  dialog.onclose = () => {
    window.removeEventListener("hashchange", close);
    root.unmount();
    dialog.remove();
  };
  window.addEventListener("hashchange", close);
  root.render(
    <Certificate
      dialog={dialog}
      start={start}
      outcome={outcome}
      card={card}
      remaining={remaining}
      reason={reason}
      farewell={farewell}
      close={close}
    />,
  );
  dialog.showModal();
}

export function chime(n: number) {
  // Audio feedback is optional on browsers that block unprimed contexts.
  try {
    const audio = new AudioContext();
    const osc = audio.createOscillator(),
      gain = audio.createGain();
    const t = audio.currentTime;
    osc.frequency.setValueAtTime(580 + n * 100, t);
    osc.frequency.exponentialRampToValueAtTime(175, t + 0.21);
    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(t + 0.25);
    window.setTimeout(() => void audio.close(), 600);
  } catch {
    /* The score remains visible. */
  }
}
