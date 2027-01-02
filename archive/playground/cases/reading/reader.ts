import type {
  Scene,
  SceneContext,
} from "../../../app/playground/shared/session/types";
import { paperView, width } from "./paper";
import { annotate, parse, paint, type Mark } from "./ink";
import { t } from "../../../app/playground/shared/i18n";
import "./reader.css";

// Keep a single output surface for the app's two scene mounts. The stream
// contains only the visible rectangle of the paper and the ink above it.
export function reader(index: number, pages: HTMLImageElement[]) {
  const frame = document.createElement("canvas");

  let interrupt = () => {};
  function create(ctx: SceneContext): Scene {
    const root = ctx.stageEl;
    const marks: Mark[] = [];
    const calls = new Map<string, number>();
    const completed = new Set<string>();
    let revision = 0,
      ready = false,
      animation = 0,
      flush = 0,
      settled = 0;
    // null means the current viewport is usable. While moving, no old
    // acknowledgement should release a new call against a different view.
    let pendingView: string | null = null;
    let paper: ReturnType<typeof paperView>;
    let count: HTMLElement;
    let observer: ResizeObserver;
    function notify(
      content: string,
      eventId = "reading_" + crypto.randomUUID(),
    ) {
      // MAP echoes a null item for an unnamed standalone event.
      ctx.getClient()?.sendStandaloneEvent({
        eventId,
        content,
      });
    }
    function renderFrame(t: number) {
      const layer = paper.draw();
      if (!layer) return;
      marks.forEach((m, i) =>
        paint(
          layer,
          m,
          i === marks.length - 1 ? 1 - (1 - t) ** 2 : 1,
          width,
          paper.total,
        ),
      );
    }
    function redraw(animated = false) {
      cancelAnimationFrame(animation);
      clearTimeout(flush);
      const start = performance.now();
      function tick() {
        const t = animated ? Math.min(1, (performance.now() - start) / 220) : 1;
        renderFrame(t);
        if (t < 1) animation = requestAnimationFrame(tick);
        // captureStream(8) can miss the last paint within a 125 ms interval.
        // Paint once more after it, including after ink animation or clearing.
        else if (ready) flush = window.setTimeout(() => renderFrame(1), 180);
      }
      tick();
      count.textContent = marks.length
        ? t("批注 {n} 笔", { n: marks.length })
        : t("等待落笔");
    }
    function moved() {
      revision++;
      redraw();
      clearTimeout(settled);
      if (!ready) return;
      pendingView = "";
      settled = window.setTimeout(() => {
        pendingView = "reading_" + crypto.randomUUID();
        notify("论文视野已变化，请看最新画面。", pendingView);
      }, 450);
    }
    function pause() {
      ready = false;
      pendingView = null;
      clearTimeout(flush);
      clearTimeout(settled);
      cancelAnimationFrame(animation);
    }
    return {
      tools: () => [annotate],
      render() {
        root.classList.add("o5-reading");
        root.innerHTML =
          '<div class="reading-guide"><select aria-label="' +
          t("跳转到论文页") +
          '"></select><button type="button">' +
          t("放大") +
          '</button><b aria-live="polite"></b></div><div class="paper-scroll" tabindex="0" role="region" aria-label="' +
          t("共读论文") +
          '"><div class="sheet"></div></div>';
        count = root.querySelector("b")!;
        paper = paperView(root, frame, pages, index);
        paper.scroll.addEventListener("scroll", moved, { passive: true });
        paper.zoom.addEventListener("click", moved);
        let size = paper.scroll.clientWidth + "x" + paper.scroll.clientHeight;
        observer = new ResizeObserver(() => {
          const next =
            paper.scroll.clientWidth + "x" + paper.scroll.clientHeight;
          if (next === size) return;
          size = next;
          paper.layout();
          moved();
        });
        observer.observe(paper.scroll);
        interrupt = () => {
          revision++;
          redraw();
        };
        redraw();
      },
      onReady() {
        ready = true;
        redraw();
        notify(
          "开始共读。用户已选好论文，请看当前画面，用中文主动讲解，边讲边批注。",
        );
      },
      onUnitStarted(e) {
        if (
          pendingView &&
          e.standalone_events?.some(
            (item: { event_id?: string }) => item?.event_id === pendingView,
          )
        )
          pendingView = null;
      },
      onToolCallBegin(e) {
        if (ready && e.tool_call_id)
          calls.set(e.tool_call_id, pendingView === null ? revision : -1);
      },
      onToolCallDone(e) {
        const id = e.tool_call_id;
        if (!ready || !id || completed.has(id)) return;
        completed.add(id);
        const previous = calls.get(id);
        calls.delete(id);
        let error = "";
        try {
          if (e.error || e.call?.name !== "annotate")
            throw Error("无法识别，请使用 annotate。");
          if (
            pendingView !== null ||
            (previous !== undefined && previous !== revision)
          )
            throw Error(
              "视野或对话已变化，本次未落笔。请依据当前画面和用户意图重新判断。",
            );
          const mark = parse(e.call.arguments, paper.view());
          if (mark.kind === "undo") {
            if (!marks.length) throw Error("当前没有批注。");
            marks.pop();
          } else if (mark.kind === "clear") marks.length = 0;
          else marks.push(mark);
          redraw(
            mark.kind !== "undo" &&
              mark.kind !== "clear" &&
              !matchMedia("(prefers-reduced-motion: reduce)").matches,
          );
        } catch (err) {
          error =
            err instanceof Error &&
            !(err instanceof SyntaxError || err instanceof TypeError)
              ? err.message
              : "批注参数格式有误。";
        }
        ctx.getClient()?.sendToolResult({
          toolCallId: id,
          content: error || "已执行，当前共 " + marks.length + " 笔批注。",
        });
        if (error) return { error };
      },
      pause,
      dispose() {
        pause();
        observer?.disconnect();
        paper?.zoom.removeEventListener("click", moved);
        paper?.scroll.removeEventListener("scroll", moved);
        root.replaceChildren();
      },
    };
  }
  return { create, frame, interrupt: () => interrupt() };
}
