import { createRoot } from "react-dom/client";
import {
  Check,
  EyeOff,
  Lightbulb,
  Shuffle,
  Trophy,
  Undo2,
  AudioLines,
} from "lucide-react";
import type { Round } from "./game";
import { t, useLang } from "../../../app/playground/shared/i18n";
import "./style.css";

type Actions = {
  next: () => void;
  accept: (word: string, positions: string) => void;
  undo: () => void;
};
function View({
  game,
  live,
  error,
  actions,
}: {
  game: Round;
  live: boolean;
  error: string;
  actions: Actions;
}) {
  useLang();
  const { board, target, done, current, history, matches } = game;
  const whole = current?.word === target;
  const count = board.replaceAll("_", "").length;
  const spokenOnly = game.spoken && !whole;
  const tip = done
    ? t("猜对了！说「下一题」或「再来一个」继续。")
    : live && spokenOnly
      ? t("O5.5 口头说出了「{word}」，可以单独确认。", {
          word: game.spoken,
        })
      : error
        ? t(error)
        : !live
          ? t("正在连接 O5.5…")
          : !current
            ? t("说说它的意思，或对着镜头比划一下。")
            : whole
              ? t("说「全对了」，或点击确认整句。")
              : count === 4
                ? t("四个字齐了，让 O5.5 报出整句。")
                : matches.length
                  ? t("告诉 O5.5 哪几个字对了，也可以点亮对应的字。")
                  : t("继续给线索，试试换个说法。");
  return (
    <>
      <div className="idiom-paper">
        <div className="ig-line">
          <span>
            <EyeOff />
            {t("第 {n} 题 · 仅你可见", { n: game.number })}
          </span>
          <button disabled={!live} onClick={actions.next}>
            <Shuffle />
            {done ? t("下一题") : t("换一题")}
          </button>
        </div>
        <div className="ig-target">{target}</div>
        <div className="ig-rule">{t("描述时，请避开上面这四个字")}</div>
      </div>
      <div className="idiom-fill" aria-live="polite">
        <div className="ig-line">
          <strong>
            {done ? (
              <>
                <Trophy />
                {t("挑战成功")}
              </>
            ) : (
              <>
                {t("已确认")} <em>{count} / 4</em>
              </>
            )}
          </strong>
          {live && game.canUndo && (
            <button onClick={actions.undo}>
              <Undo2 />
              {t("撤销确认")}
            </button>
          )}
        </div>
        <div
          className="ig-squares"
          aria-label={t("已确认 {board}", { board })}
        >
          {[...board].map((c, i) => (
            <div key={i} className={c === "_" ? "" : "ink"}>
              {c === "_" ? "" : c}
            </div>
          ))}
        </div>
      </div>
      <div className="idiom-log">
        <div className="ig-line">
          <strong>
            <AudioLines />
            {t("O5.5 的猜测")}
          </strong>
          <span>{t("{n} 次", { n: history.length })}</span>
        </div>
        <div className="ig-clue">
          <Lightbulb />
          {current?.clue || t("O5.5 听到或看到的线索会出现在这里")}
        </div>
        <div className="ig-proposal">
          {current ? (
            [...current.word].map((c, i) => {
              const active = live && !done && matches.includes(i + 1);
              return (
                <button
                  key={i}
                  disabled={!active}
                  aria-label={t("确认第{n}字{c}", { n: i + 1, c })}
                  onClick={() =>
                    actions.accept(current.word, String(i + 1))
                  }
                >
                  {c === "_" ? "·" : c}
                  {active && <Check />}
                </button>
              );
            })
          ) : (
            <span>{spokenOnly ? game.spoken : t("等你给出第一条线索")}</span>
          )}
          {live && (whole || spokenOnly) && !done && (
            <button
              className="ig-all"
              onClick={() => actions.accept(target, "1234")}
            >
              {whole ? t("确认整句") : t("确认口头答案")}
            </button>
          )}
        </div>
        <div role="status" className="ig-tip">
          {tip}
        </div>
        {history.length > 1 && (
          <div className="ig-history" key={history.length}>
            {history
              .slice(0, -1)
              .reverse()
              .map(({ word, clue }, i) => (
                <div key={i}>
                  <b>{word.replaceAll("_", "□")}</b>
                  <span>{clue}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </>
  );
}
export function mount(stage: HTMLElement, actions: Actions) {
  const root = createRoot(stage);
  return {
    paint(game: Round, live: boolean, error: string) {
      root.render(
        <View game={game} live={live} error={error} actions={actions} />,
      );
    },
    dispose() {
      queueMicrotask(() => root.unmount());
    },
  };
}
