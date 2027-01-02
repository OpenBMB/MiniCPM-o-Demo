import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BookOpen,
  ChevronRight,
  Eraser,
  FilePlus2,
  LoaderCircle,
  Pencil,
  Redo2,
  Undo2,
} from 'lucide-react';
import type { Paper } from './paper';
import type { Book } from './narrate';
import { Reader } from './Reader';
import './story.css';

export type Phase =
  'connecting' | 'live' | 'finishing' | 'confirm' | 'offline' | 'rendering' | 'ready' | 'partial';
export type State = {
  phase: Phase;
  book: Book;
  calls: string[];
  progress: number;
  error: string;
  sheet: number;
};
export type Actions = {
  render: () => void;
  fresh: () => void;
  finish: () => void;
  record: () => void;
  useDraft: () => void;
  cancel: () => void;
};
const colors = {
  墨蓝: '#273456',
  海蓝: '#3675e8',
  松绿: '#239c7d',
  金黄: '#fdbb34',
  珊瑚红: '#f35c50',
  紫罗兰: '#9567da',
};

const englishColors: Record<string, string> = {
  墨蓝: 'Navy',
  海蓝: 'Blue',
  松绿: 'Green',
  金黄: 'Gold',
  珊瑚红: 'Coral',
  紫罗兰: 'Violet',
};
export function studio(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  board: Paper,
  en: boolean,
  actions: Actions,
) {
  const root = createRoot(host);
  canvas.setAttribute('aria-label', en ? 'Drawing canvas' : '自由画板');
  const attach = (el: HTMLDivElement | null) => {
    if (el && canvas.parentElement !== el) el.replaceChildren(canvas);
  };
  function change(fn: () => void) {
    fn();
    actions.render();
  }
  function Desk({ state }: { state: State }) {
    const { phase, book, error, sheet } = state;
    const finishing = phase === 'finishing';
    const finishLabel = en ? 'Finish' : '结束创作';
    const busyLabel = en ? 'Finishing' : '正在定稿';
    const [preview, view] = useState<number>();
    const last = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      if (phase !== 'live' || canvas.width) return;
      // The call header and the drawing surface mount in separate React roots.
      // Wait for the first non-empty layout, then keep this ratio for every sheet.
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (!width || !height) return;
        observer.disconnect();
        board.fit(width, height);
      });
      observer.observe(canvas.parentElement!);
      return () => observer.disconnect();
    }, [phase]);
    useEffect(() => {
      if (last.current) last.current.scrollLeft = last.current.scrollWidth;
    }, [book.pages.length]);
    return (
      <>
        <div className="story-top">
          <strong>
            <Pencil />
            {en ? 'Canvas' : '画板'}
          </strong>
          <fieldset disabled={board.locked} className="story-kit">
            <button
              data-ghost
              aria-label={en ? 'Pen' : '画笔'}
              title={en ? 'Pen' : '画笔'}
              aria-pressed={!board.eraser}
              onClick={() => change(() => (board.eraser = false))}
            >
              <Pencil />
            </button>
            <button
              data-ghost
              aria-label={en ? 'Eraser' : '橡皮擦'}
              title={en ? 'Eraser' : '橡皮擦'}
              aria-pressed={board.eraser}
              onClick={() => change(() => (board.eraser = true))}
            >
              <Eraser />
            </button>
            <div className="story-swatches">
              {Object.entries(colors).map(([label, color]) => (
                <button
                  data-ghost
                  key={label}
                  title={en ? englishColors[label] : label}
                  aria-label={en ? englishColors[label] : label}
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
              aria-label={en ? 'Brush size' : '笔触粗细'}
              title={en ? 'Brush size' : '笔触粗细'}
              type="range"
              min={3}
              max={36}
              value={board.size}
              onChange={(e) => change(() => (board.size = Number(e.target.value)))}
            />
            <button
              data-ghost
              aria-label={en ? 'Undo' : '撤销'}
              title={en ? 'Undo' : '撤销'}
              disabled={!board.undoable}
              onClick={board.undo}
            >
              <Undo2 />
            </button>
            <button
              data-ghost
              aria-label={en ? 'Redo' : '重做'}
              title={en ? 'Redo' : '重做'}
              disabled={!board.redoable}
              onClick={board.redo}
            >
              <Redo2 />
            </button>
          </fieldset>
          <span>
            {en ? 'Page' : '画纸'} {String(sheet).padStart(2, '0')}
          </span>
          <button
            data-ghost
            disabled={board.locked || !board.dirty}
            onClick={actions.fresh}
            title={en ? 'Keep this drawing and start a fresh page' : '保留这张画，换张空白纸'}
          >
            <FilePlus2 />
            {en ? 'New page' : '换纸'}
          </button>
          <button
            className="story-cta"
            onClick={actions.finish}
            aria-busy={finishing}
            disabled={board.locked || (!board.dirty && !book.pages.length)}
          >
            {finishing ? (
              <LoaderCircle className="story-spin" aria-hidden="true" />
            ) : (
              <BookOpen aria-hidden="true" />
            )}
            <span>{finishing ? busyLabel : finishLabel}</span>
          </button>
          <small className="story-usage">
            {en ? 'Narration uses additional model quota.' : '定稿配音会额外使用模型额度。'}
          </small>
        </div>
        <div className="story-work">
          <div className="story-paper" ref={attach} />
          {!board.dirty && (
            <span>
              {phase === 'connecting'
                ? en
                  ? 'Connecting…'
                  : '正在连接…'
                : en
                  ? 'Draw to start your story'
                  : '随手画一笔，故事从这里开始'}
            </span>
          )}
        </div>
        <div className="story-strip" ref={last}>
          <BookOpen />{' '}
          <b>
            {book.pages.length
              ? book.pages.length + (en ? ' pages' : ' 页')
              : en
                ? 'My book'
                : '我的绘本'}
          </b>
          {!book.pages.length && (
            <small>{en ? 'Your illustrations will appear here.' : '精彩的画面会留在这里'}</small>
          )}
          {book.pages.map((p, i) => (
            <button
              data-ghost
              key={i}
              title={p.draft}
              aria-label={en ? 'Preview page ' + (i + 1) : '预览第 ' + (i + 1) + ' 页'}
              onClick={() => view(preview === i ? undefined : i)}
            >
              <img src={p.image} alt="" />
              <span>{i + 1}</span>
            </button>
          ))}
        </div>
        {preview !== undefined && (
          <div className="story-preview" onClick={() => view(undefined)}>
            <img alt={en ? 'Saved illustration' : '留存的原画'} src={book.pages[preview].image} />
            <span>{book.pages[preview].draft}</span>
            <button data-ghost>{en ? 'Close' : '收起'}</button>
          </div>
        )}
        {error && (
          <div role="alert">
            {error}
            <button data-ghost disabled={!board.dirty && !book.pages.length} onClick={actions.useDraft}>
              {en ? 'Make a book from this draft' : '按现有记录成书'}
            </button>
            <small className="story-usage">
              {en
                ? 'Starts a separate audio + video session for narration and uses additional model quota.'
                : '将另开音视频实时会话逐页配音，额外消耗模型额度。'}
            </small>
          </div>
        )}
      </>
    );
  }
  return {
    paint(state: State) {
      const reading = ['confirm', 'ready', 'rendering', 'partial'].includes(state.phase);
      root.render(
        <div className="story-studio">
          {reading ? <Reader en={en} state={state} actions={actions} /> : <Desk state={state} />}
          <details className="story-inspector">
            <summary title={en ? 'Story memory and tools' : '故事记忆与工具调用'}>
              <ChevronRight />
              {en ? 'Story log' : '创作记录'} · {state.calls.length}
            </summary>
            <div>
              {en ? 'Memory · ' : '当前记忆　'}
              {state.book.memory || (en ? 'Empty' : '尚无记录')}
            </div>
            {state.calls.map((item, i) => (
              <div key={i}>{item}</div>
            ))}
            {state.book.pages.map((p, i) => (
              <div key={i}>
                {en ? 'Page ' + (i + 1) : '第 ' + (i + 1) + ' 页 · ' + p.source + '留存'}　{p.draft}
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
