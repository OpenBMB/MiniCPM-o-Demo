import { createRoot } from 'react-dom/client';

import icon from '../../scene-art/play-fruit.png';
import type { SentFrame, Scene, SceneContext } from '../types';
import { Board } from './Board';
import { Orchard, duration, sliceIntervalMs, type SliceResult } from './game';
import './style.css';

/** 绑定单局计时、工具调用与实时预览。接通后才开始倒计时。 */
export function create(
  ctx: SceneContext,
  endSession: () => void,
  frame?: HTMLCanvasElement,
  readSentFrame?: (id?: string) => SentFrame | undefined,
): Scene {
  const root = createRoot(ctx.stageEl);
  const seen = new Set<string>();
  const english = ctx.access.language === 'en';
  const game = new Orchard(ctx.en, english);
  let start: number | undefined;
  let timer = 0;
  let stopped = false;
  let cancelBatch: (() => void) | undefined;
  const elapsed = () => (start === undefined ? -1 : Math.min(duration, performance.now() - start));
  function paint() {
    if (stopped) return;
    if (start === undefined) {
      root.render(
        <div className="fruit-wait" role="status">
          <img src={icon} alt="" />
          <strong>{ctx.en ? 'Connecting to AI Hero…' : '正在连接AI侠客…'}</strong>
        </div>,
      );
      return;
    }
    const ms = elapsed();
    if (ms >= duration) {
      stop();
      endSession();
      return;
    }
    game.advance(ms);

    root.render(
      <Board en={ctx.en} game={game} ms={ms} elapsed={elapsed} frame={frame} sent={readSentFrame?.()} />,
    );
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    cancelBatch?.();
    if (start !== undefined) {
      root.render(<Board en={ctx.en} game={game} ms={duration} elapsed={elapsed} />);
    }
  }
  return {
    render: paint,
    onReady() {
      const client = ctx.getClient();
      if (!client || stopped || start !== undefined) return;
      start = performance.now();
      // 棋盘刷新和连切间隔独立计时。
      timer = window.setInterval(paint, 150);
      client.sendStandaloneEvent({
        eventId: 'fruit_start',
        content: english
          ? 'Round started. Slice freely and silently using game slice. Keep watching for new IDs. Speak only when directed.'
          : '游戏已开始。静默自主切水果，看到多个清晰编号就立刻用一条 game slice 连切。持续看新画面出刀，等玩家开口指挥再说话。',
      });
      paint();
    },
    onToolCallDone(e) {
      const client = ctx.getClient();
      const id = e.tool_call_id;
      if (!client || stopped || start === undefined || !id || seen.has(id)) return;
      seen.add(id);
      let args = e.call?.arguments;
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = null;
        }
      }
      const valid =
        !e.error &&
        e.call?.name === 'run' &&
        typeof args === 'object' &&
        args !== null &&
        'command' in args &&
        Object.keys(args).length === 1 &&
        typeof args.command === 'string'
          ? args.command
          : undefined;
      // 新指令取消尚未执行的连切，旧调用仍收到本次实际命中结果。
      if (valid) cancelBatch?.();
      const schedule = (part: SliceResult) => {
        const next = part.next;
        if (!next) {
          if (!stopped)
            client.sendToolResult({
              toolCallId: id,
              content: part.content,
              ok: part.ok,
            });
          paint();
          return;
        }
        const handle = window.setTimeout(() => {
          cancelBatch = undefined;
          schedule(next(elapsed()));
        }, sliceIntervalMs);
        cancelBatch = () => {
          cancelBatch = undefined;
          window.clearTimeout(handle);
          schedule(next(null));
        };
        paint();
      };
      schedule(game.run(valid, elapsed()));
    },
    pause: stop,
    dispose() {
      stop();
      queueMicrotask(() => root.unmount());
    },
  };
}
