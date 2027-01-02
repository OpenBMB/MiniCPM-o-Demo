import { connectionSettings, model, prefix } from "../../app/runtime";
import { getLang, t } from "../../../app/playground/shared/i18n";
import { base64 } from "../../../app/playground/shared/media/files";
import {
  realtimeProtocols,
  realtimeUrl,
} from "../../../app/playground/shared/session/urls";
import { FcRealtimeClient } from "../../../app/shared/core/realtime-client.js";
import { textFromSteps } from "../../../app/shared/core/ui-utils.js";
import prompt from "./narration.txt?raw";
import promptEn from "./narration.en.txt?raw";

export interface Page {
  image: string;
  draft: string;
  source: "O5.5" | "换纸" | "画板" | "讲述";
  reading?: { text: string; audio: string };
}

export interface Book {
  title: string;
  memory: string;
  pages: Page[];
}

// The realtime player decodes f32 mono at 24 kHz. Only the second session's
// response.spoken.delta is allowed into the book.
function wave(chunks: Float32Array[]) {
  const count = chunks.reduce((n, c) => n + c.length, 0);
  const data = new ArrayBuffer(44 + count * 2);
  const view = new DataView(data);
  const tag = (offset: number, name: string) =>
    [...name].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, data.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, count * 2, true);
  let at = 44,
    peak = 0;
  for (const chunk of chunks)
    for (const value of chunk) {
      const v = Math.min(1, Math.max(-1, value));
      peak = Math.max(peak, Math.abs(v));
      view.setInt16(at, Math.round(v * 32767), true);
      at += 2;
    }
  if (!(peak > 0.001) || count < 4800) throw Error("这页没有收到有效声音");
  return "data:audio/wav;base64," + base64(data);
}

class NoNarration extends Error {}

// One request in flight at a time. Wait for unit metrics after commit and
// delayed audio, before changing illustrations. No live devices in this pass.
export async function narrate(
  book: Book,
  signal: AbortSignal,
  progress: (index: number) => void,
) {
  // After a completed turn O5.5 can keep listening despite the next page event.
  // Reconnect once for that page only. Keep all completed audio.
  const retried = new Set<number>();
  while (!signal.aborted) {
    try {
      return await session(book, signal, progress);
    } catch (error) {
      const page = book.pages.findIndex((p) => !p.reading);
      if (!(error instanceof NoNarration) || page < 0 || retried.has(page))
        throw error;
      retried.add(page);
    }
  }
  throw Error("已取消配音");
}
async function session(
  book: Book,
  signal: AbortSignal,
  progress: (index: number) => void,
) {
  const settings = connectionSettings();
  if (!settings.apiKey) throw Error(t("请先在 API Key 设置中填写 Key。"));
  const url = realtimeUrl(settings.apiBase, model, "omni");
  const protocols = realtimeProtocols(
    settings.apiKey,
    settings.apiKeyBase,
    settings.apiBase,
  );
  const silence = base64(new Float32Array(16000).buffer);
  const client = new FcRealtimeClient() as unknown as Omit<
    FcRealtimeClient,
    "appendAudio" | "sendStandaloneEvent"
  > & {
    appendAudio: (arg: { audioBase64: string; videoFrame: string }) => void;
    sendStandaloneEvent: (arg: { eventId: string; content: string }) => void;
  };
  const pages = book.pages;
  await new Promise<void>((resolve, reject) => {
    let closed = false,
      timer = 0,
      index = -1,
      units = 0,
      text = "",
      end = false;
    let chunks: Float32Array[] = [];
    function close(error?: Error) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      client.onStatus = null;
      client.onEvent = null;
      client.close();
      if (error) reject(error);
      else resolve();
    }
    function cancel() {
      close(Error("已取消配音"));
    }
    function timeout() {
      clearTimeout(timer);
      timer = window.setTimeout(() => close(Error("等待 O5.5 超时")), 45000);
    }
    function input() {
      if (++units > 6 && !text && !chunks.length)
        return close(new NoNarration("O5.5 没有开始讲述这一页"));
      if (units > 50) return close(Error("没有收到完整的讲述"));
      client.appendAudio({
        audioBase64: silence,
        videoFrame: pages[index].image.split(",")[1],
      });
    }
    function next() {
      index = pages.findIndex((p) => !p.reading);
      if (index < 0) return close();
      progress(index);
      text = "";
      end = false;
      units = 0;
      chunks = [];
      const content = JSON.stringify({
        书名: book.title,
        最终梗概: book.memory,
        上页正文: pages[index - 1]?.reading?.text,
        当前页: index + 1,
        总页数: pages.length,
      });
      client.sendStandaloneEvent({
        eventId: "page_" + (index + 1),
        content: "请直接讲述当前页。绘本资料 " + content,
      });
      input();
    }
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    timeout();
    client.onStatus = () => close(Error("配音连接已断开"));
    client.onEvent = (e: any) => {
      if (closed) return;
      try {
        switch (e.type) {
          case "session.failed":
          case "session.closed":
          case "error":
            return close(Error(e.error?.message || "O5.5 配音会话结束"));
          case "session.created":
            timeout();
            return next();
          case "response.spoken.delta":
            text += textFromSteps(e.steps);
            if (e.audio)
              chunks.push(
                new Float32Array(
                  Uint8Array.from(atob(e.audio), (c) => c.charCodeAt(0)).buffer,
                ),
              );
            break;
          case "response.spoken.end":
            end = e.reason === "turn_eos" || e.reason === "listen";
            break;
          case "response.unit.metrics":
            timeout();
            if (end && text.trim()) {
              pages[index].reading = { text: text.trim(), audio: wave(chunks) };
              next();
            } else input();
            break;
        }
      } catch (err) {
        close(err instanceof Error ? err : Error("配音数据异常"));
      }
    };
    client
      .connect(url, protocols)
      .then(() => {
        if (closed) return client.disconnect();
        client.initSession({
          fc_duplex: true,
          generate_audio: true,
          system: {
            segments: [
              { kind: "text", text: prefix(true) },
              {
                kind: "text",
                text: (getLang() === "en" ? promptEn : prompt).trim(),
              },
            ],
          },
          max_slice_nums: 2,
        });
      })
      .catch(() => close(Error("无法连接 O5.5 配音服务")));
  });
}
