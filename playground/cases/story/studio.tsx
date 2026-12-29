import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  ChevronRight,
  Download,
  Eraser,
  FilePlus2,
  LoaderCircle,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import type { Paper } from "./paper";
import type { Book } from "./narrate";
import { t, useLang } from "../../../app/playground/shared/i18n";
import { download } from "./export";
import "./story.css";

export type Phase =
  | "connecting"
  | "live"
  | "finishing"
  | "offline"
  | "rendering"
  | "ready"
  | "partial";
type State = {
  phase: Phase;
  book: Book;
  calls: string[];
  progress: number;
  error: string;
  sheet: number;
};
type Actions = {
  render: () => void;
  fresh: () => void;
  finish: () => void;
  record: () => void;
  useDraft: () => void;
  cancel: () => void;
};
const colors = {
  墨蓝: "#273456",
  海蓝: "#3675e8",
  松绿: "#239c7d",
  金黄: "#fdbb34",
  珊瑚红: "#f35c50",
  紫罗兰: "#9567da",
};

function Reader({ state, actions }: { state: State; actions: Actions }) {
  useLang();
  const { book, phase, progress, error } = state;
  const { pages } = book;
  const [selected, select] = useState(0);
  const [notice, announce] = useState("");
  const player = useRef<HTMLAudioElement>(null);
  const auto = useRef(false);
  const busy = phase === "rendering";
  const index = busy ? progress : selected;
  const page = pages[index];
  function show(n: number, play = false) {
    const audio = player.current!;
    auto.current = play;
    audio.pause();
    select(n);
    announce("");
    const reading = pages[n].reading;
    if (!reading) return;
    audio.src = reading.audio;
    if (play)
      void audio.play().catch(() => announce(t("请点击播放器继续")));
  }
  useEffect(() => {
    const el = player.current;
    return () => el?.pause();
  }, []);
  return (
    <div className="story-reader">
      <div className="story-top">
        <strong>
          <BookOpenCheck />
          {t(book.title)}
        </strong>
        <span>
          {index + 1} / {pages.length}
        </span>
      </div>
      <div className="story-spread">
        <img
          src={page.image}
          alt={t("第 {n} 页原画", { n: index + 1 })}
        />
        <div className="story-copy">
          {busy ? (
            <>
              <LoaderCircle className="story-spin" />
              {t("O5.5 正在重新讲述第 {n} 页", { n: index + 1 })}
              <small>{t("麦克风已释放，请保留本页")}</small>
              <button onClick={actions.cancel}>{t("停止配音")}</button>
            </>
          ) : (
            <>
              {page.reading?.text || page.draft || t("本页待配音")}
              <audio
                ref={player}
                controls
                hidden={!page.reading}
                src={page.reading?.audio}
                onEnded={() => {
                  if (auto.current && selected + 1 < pages.length)
                    show(selected + 1, true);
                  else auto.current = false;
                }}
              />
              {notice && <small>{notice}</small>}
              {phase === "partial" && (
                <>
                  <small role="alert">{t(error)}</small>
                  <button className="story-cta" onClick={actions.record}>
                    <RotateCcw />
                    {t("继续配音")}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {!busy && (
        <div className="story-nav">
          <button
            disabled={!index}
            aria-label={t("上一页")}
            onClick={() => show(index - 1)}
          >
            <ArrowLeft />
          </button>
          {phase === "ready" && (
            <>
              <button className="story-cta" onClick={() => show(0, true)}>
                <Play />
                {t("从头播放")}
              </button>
              <button
                onClick={() => download(book)}
                title={t("下载可离线播放的 HTML 绘本")}
              >
                <Download />
                {t("保存绘本")}
              </button>
            </>
          )}
          <button
            disabled={index === pages.length - 1}
            aria-label={t("下一页")}
            onClick={() => show(index + 1)}
          >
            <ArrowRight />
          </button>
        </div>
      )}
      {phase === "ready" && (
        <small>
          {t("点击播放器重听本页，保存后可离线翻阅。离开前记得保存。")}
        </small>
      )}
    </div>
  );
}

export function studio(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  board: Paper,
  actions: Actions,
) {
  const root = createRoot(host);
  canvas.setAttribute("aria-label", t("自由画板"));
  const attach = (el: HTMLDivElement | null) => {
    if (el && canvas.parentElement !== el) el.replaceChildren(canvas);
  };
  function change(fn: () => void) {
    fn();
    actions.render();
  }
  function Desk({ state }: { state: State }) {
    useLang();
    const { phase, book, error, sheet } = state;
    const [preview, view] = useState<number>();
    const last = useRef<HTMLDivElement>(null);
    useEffect(() => {
      if (last.current) last.current.scrollLeft = last.current.scrollWidth;
    }, [book.pages.length]);
    return (
      <>
        <div className="story-top">
          <strong>
            <Pencil />
            {t("我画O5.5讲")}
          </strong>
          <span>
            {t("画纸 {n}", { n: String(sheet).padStart(2, "0") })}
          </span>
          <button
            disabled={board.locked || !board.dirty}
            onClick={actions.fresh}
            title={t("保留这张画，换张空白纸")}
          >
            <FilePlus2 />
            {t("换纸")}
          </button>
          <button
            className="story-cta"
            onClick={actions.finish}
            disabled={board.locked || (!board.dirty && !book.pages.length)}
          >
            {phase === "finishing" ? (
              <>
                <LoaderCircle className="story-spin" />
                {t("正在定稿")}
              </>
            ) : (
              <>
                <BookOpen />
                {t("结束创作")}
              </>
            )}
          </button>
        </div>
        <div className="story-work">
          <fieldset disabled={board.locked} className="story-kit">
            <button
              aria-label={t("画笔")}
              title={t("画笔")}
              aria-pressed={!board.eraser}
              onClick={() => change(() => (board.eraser = false))}
            >
              <Pencil />
            </button>
            <button
              aria-label={t("橡皮擦")}
              title={t("橡皮擦")}
              aria-pressed={board.eraser}
              onClick={() => change(() => (board.eraser = true))}
            >
              <Eraser />
            </button>
            <div className="story-swatches">
              {Object.entries(colors).map(([label, color]) => (
                <button
                  key={label}
                  title={t(label)}
                  aria-label={t(label)}
                  aria-pressed={board.color === color && !board.eraser}
                  style={{ color }}
                  onClick={() =>
                    change(() => {
                      board.color = color;
                      board.eraser = false;
                    })
                  }
                />
              ))}
            </div>
            <input
              aria-label={t("笔触粗细")}
              title={t("笔触粗细")}
              type="range"
              min={3}
              max={36}
              value={board.size}
              onChange={(e) =>
                change(() => (board.size = Number(e.target.value)))
              }
            />
            <button
              aria-label={t("撤销")}
              title={t("撤销")}
              disabled={!board.undoable}
              onClick={board.undo}
            >
              <Undo2 />
            </button>
            <button
              aria-label={t("重做")}
              title={t("重做")}
              disabled={!board.redoable}
              onClick={board.redo}
            >
              <Redo2 />
            </button>
          </fieldset>
          <div className="story-paper">
            <div ref={attach} />
            {!board.dirty && (
              <span>
                {phase === "connecting"
                  ? t("正在连接 O5.5…")
                  : t("随手画一笔，故事从这里开始")}
              </span>
            )}
          </div>
        </div>
        <div className="story-strip" ref={last}>
          <BookOpen />{" "}
          <b>
            {book.pages.length
              ? t("{n} 页", { n: book.pages.length })
              : t("我的绘本")}
          </b>
          {!book.pages.length && (
            <small>{t("精彩的画面会留在这里")}</small>
          )}
          {book.pages.map((p, i) => (
            <button
              key={i}
              title={p.draft}
              aria-label={t("预览第 {n} 页", { n: i + 1 })}
              onClick={() => view(preview === i ? undefined : i)}
            >
              <img src={p.image} alt="" />
              <span>{i + 1}</span>
            </button>
          ))}
        </div>
        {preview !== undefined && (
          <div className="story-preview" onClick={() => view(undefined)}>
            <img alt={t("留存的原画")} src={book.pages[preview].image} />
            <span>{book.pages[preview].draft}</span>
            <button>{t("收起")}</button>
          </div>
        )}
        {error && (
          <div role="alert">
            {t(error)}
            <button
              disabled={!board.dirty && !book.pages.length}
              onClick={actions.useDraft}
            >
              {t("按现有记录成书")}
            </button>
          </div>
        )}
      </>
    );
  }
  return {
    paint(state: State) {
      const reading = ["ready", "rendering", "partial"].includes(state.phase);
      root.render(
        <div className="story-studio">
          {reading ? (
            <Reader state={state} actions={actions} />
          ) : (
            <Desk state={state} />
          )}
          <details className="story-inspector">
            <summary>
              <ChevronRight />
              {t("故事记忆与工具调用 · {n}", {
                n: state.calls.length,
              })}
            </summary>
            <div>
              {t("当前记忆")}　{state.book.memory || t("尚无记录")}
            </div>
            {state.calls.map((item, i) => (
              <div key={i}>{item}</div>
            ))}
            {state.book.pages.map((p, i) => (
              <div key={i}>
                {t("第 {n} 页 · {source}留存", {
                  n: i + 1,
                  source: t(p.source),
                })}
                　{p.draft}
              </div>
            ))}
          </details>
        </div>,
      );
    },
    dispose() {
      queueMicrotask(() => root.unmount());
    },
  };
}
