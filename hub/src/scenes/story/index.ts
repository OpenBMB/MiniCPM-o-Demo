import type { ActivityModule } from '../types';
import { paper } from './paper';
import { narrate, type Book, type Page } from './narrate';
import { studio, type Phase } from './studio';
import englishPrompt from './prompt.en.txt?raw';
import prompt from './prompt.txt?raw';
import narrationPrompt from './narration.txt?raw';

import { englishTools, tools, parse } from './tools';

export default {
  prompt: prompt.trim(),
  narrationPrompt: narrationPrompt.trim(),
  tools,
  english: { prompt: englishPrompt.trim(), tools: englishTools },
  create(ctx, endSession, frame, readFrame) {
    const english = ctx.access.language === 'en';
    if (!frame) throw Error(ctx.en ? 'Could not load the canvas' : '画板初始化失败');
    let phase: Phase = 'connecting',
      disposed = false,
      timeout = 0,
      request = 0,
      progress = 0,
      error = '';
    const book: Book = {
      model: ctx.access.model,
      title: english ? 'My Storybook' : '我的绘本',
      memory: '',
      pages: [],
    };
    const calls: string[] = [];
    const seen = new Set<string>();
    const board = paper(frame, render);
    let currentImage = '',
      sheet = 1,
      spoken = '',
      line = '',
      captured = '';
    let recording: AbortController | undefined;
    let pictureAtInput = '',
      previousBlank = '';
    const pending = new Map<string, { image: string; sheet: number }>();
    const display = studio(ctx.stageEl, frame, board, ctx.en, {
      fresh,
      finish,
      render,
      record,
      cancel: () => recording?.abort(),
      useDraft,
    });
    function render() {
      if (disposed) return;
      board.locked = phase !== 'live';
      display.paint({ phase, book, calls, progress, error, sheet });
    }
    function image() {
      return currentImage || (board.dirty ? board.snapshot() : '');
    }
    function save(p: Page) {
      if (!p.image) return;
      const last = book.pages.at(-1);
      if (last?.image === p.image) {
        if (p.source === 'MiniCPM-o 5.5') Object.assign(last, p);
      } else book.pages.push(p);
    }
    function capture(source: '换纸' | '画板') {
      if (!board.dirty) return;
      const img = board.snapshot();
      if (img === captured) return;
      save({ image: img, draft: spoken.slice(-240), source });
      captured = img;
    }
    function fresh() {
      if (phase !== 'live' || !board.dirty) return;
      capture('换纸');
      sheet++;
      spoken = line = currentImage = pictureAtInput = captured = '';
      board.fresh();
    }
    function finish() {
      if (phase !== 'live' || (!board.dirty && !book.pages.length)) return;
      const client = ctx.getClient();
      if (!client) return;
      error = '';
      phase = 'finishing';
      render();
      client.sendStandaloneEvent({
        eventId: 'story_finish_' + ++request,
        content: english
          ? 'The user chose Finish. Call finish_story with the title and complete plot including its ending.'
          : '用户点击结束创作。请用 finish_story 提交书名和包含结局的最终梗概。',
      });
      timeout = window.setTimeout(() => {
        if (phase === 'finishing') {
          phase = 'live';
          error = ctx.en
            ? 'No final draft yet. Keep drawing, retry, or make a book from the current pages.'
            : '还没收到定稿。可以继续画、重新结束，或按现有记录成书。';
          render();
        }
      }, 25000);
    }
    function useDraft() {
      if (phase !== 'live' && phase !== 'offline') return;
      bind(
        book.title,
        book.memory || [...book.pages.map((p) => p.draft), spoken].join(' ').trim().slice(-1500),
        true,
      );
    }
    function bind(title: string, memory: string, autoNarrate: boolean) {
      clearTimeout(timeout);
      book.title = title;
      book.memory = memory;
      capture('画板');
      if (!book.pages.length) return;
      phase = autoNarrate ? 'rendering' : 'confirm';
      endSession();
      if (autoNarrate) void record();
      else render();
    }
    async function record() {
      if (disposed || recording || !book.pages.length) return;
      const job = new AbortController();
      recording = job;
      error = '';
      phase = 'rendering';
      progress = book.pages.findIndex((p) => !p.reading);
      render();
      try {
        await narrate(book, ctx.access, ctx.en, job.signal, (index) => {
          progress = index;
          render();
        });
        phase = 'ready';
      } catch (e) {
        phase = 'partial';
        error = job.signal.aborted
          ? ctx.en
            ? 'Narration stopped.'
            : '配音已停止。'
          : e instanceof Error
            ? e.message
            : ctx.en
              ? 'Narration failed.'
              : '配音失败';
      } finally {
        recording = undefined;
        render();
      }
    }
    return {
      render,
      onReady() {
        if (phase !== 'connecting' || disposed) return;
        phase = 'live';
        render();
        ctx.getClient()?.sendStandaloneEvent({
          eventId: 'story_open',
          content: english
            ? 'The canvas is ready. Invite the user to draw in one sentence.'
            : '画板已接通，请用一句话邀请用户自由画画。',
        });
      },
      onUnitStarted(e) {
        const sent = readFrame?.(e.input_id);
        if (!sent) return;
        if (!board.dirty && !previousBlank) previousBlank = sent.jpeg;
        const img =
          board.dirty && sent.jpeg !== previousBlank ? 'data:image/jpeg;base64,' + sent.jpeg : '';
        if (currentImage !== img) {
          currentImage = img;
          pictureAtInput = img ? board.snapshot() : '';
        }
      },
      onSpokenDelta(_e, text) {
        if (board.dirty) line += text;
      },
      onSpokenEnd(e) {
        if (!['listen', 'turn_eos'].includes(e.reason) || !line.trim()) return;
        spoken = (spoken + line).slice(-1500);
        // Preserve the picture behind a completed spoken turn if it changed
        // without a save_page. No event or timing suggestion goes back to the model.
        if (
          phase === 'live' &&
          e.reason === 'turn_eos' &&
          currentImage &&
          board.dirty &&
          !pending.size &&
          book.pages.at(-1)?.image !== currentImage
        ) {
          save({ image: currentImage, draft: line, source: '讲述' });
          captured = pictureAtInput;
          render();
        }
        line = '';
      },
      onToolCallBegin(e) {
        if (e.tool_call_id) pending.set(e.tool_call_id, { image: image(), sheet });
      },
      onToolCallDone(e) {
        const id = e.tool_call_id,
          client = ctx.getClient();
        if (!id || !client || disposed || seen.has(id)) return;
        seen.add(id);
        const start = pending.get(id);
        pending.delete(id);
        const name = e.call?.name;
        const args = !e.error && parse(name ?? '', e.call?.arguments);
        const reply = (ok: boolean, detail: string) => {
          const result = {
            ok,
            detail,
            pages: book.pages.length,
            memory: book.memory,
          };
          client.sendToolResult({
            toolCallId: id,
            content: JSON.stringify(result),
          });
          calls.push(
            String(name) +
              ' · ' +
              (ok ? (ctx.en ? 'Done' : '成功') : ctx.en ? 'Skipped' : '未执行') +
              ' · ' +
              detail,
          );
          render();
          return ok ? { cardTitle: detail } : { error: detail };
        };
        if (!args || !['live', 'finishing'].includes(phase))
          return reply(
            false,
            english ? 'Check the tool arguments and call status.' : '请检查工具名、参数和会话状态',
          );
        if (name === 'update_story') {
          book.memory = args.memory;
          return reply(true, args.memory);
        }
        if (name === 'save_page') {
          if (start && start.sheet !== sheet)
            return reply(
              false,
              english ? 'The previous page is already saved.' : '用户已换纸，上一张画已保留',
            );
          const img = start?.image ?? image();
          if (!img) return reply(false, english ? 'No drawing yet.' : '还没有画面');
          save({ image: img, draft: args.text, source: 'MiniCPM-o 5.5' });
          ctx.note?.(
            (english ? 'Page ' + book.pages.length + ' · ' : '第 ' + book.pages.length + ' 页 · ') +
              args.text,
          );
          captured = currentImage === img ? pictureAtInput : img;
          return reply(
            true,
            (english ? 'Page ' + book.pages.length + ' · ' : '第 ' + book.pages.length + ' 页 · ') +
              args.text,
          );
        }
        if (!book.pages.length && !board.dirty)
          return reply(false, english ? 'Wait for the user to draw.' : '请等用户先画画');
        if (phase === 'live' && !ctx.speechSeen())
          return reply(false, english ? 'The user has not asked to finish.' : '未收到用户的结束请求');
        const initiatedByButton = phase === 'finishing';
        book.memory = args.memory;
        const outcome = reply(
          true,
          english ? 'Finalized ' + args.title : '收到定稿《' + args.title + '》',
        );
        ctx.note?.(english ? args.title : '《' + args.title + '》');
        bind(args.title, args.memory, initiatedByButton);
        return outcome;
      },
      pause() {
        clearTimeout(timeout);
        if (phase === 'live' || phase === 'finishing') {
          phase = 'offline';
          error = ctx.en
            ? 'The call ended. Reconnect to narrate the drawings and story on this page.'
            : '共创已结束。画稿和故事暂留在本页，可以重新连接后配音。';
          render();
        }
      },
      dispose() {
        disposed = true;
        clearTimeout(timeout);
        recording?.abort();
        board.dispose();
        display.dispose();
      },
    };
  },
} satisfies ActivityModule;
