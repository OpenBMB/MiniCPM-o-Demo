import {
  JUDGE_PREFIX_EN,
  JUDGE_PREFIX_ZH,
  SYSTEM_PREFIX_ZH_NO_THINK,
  SYSTEM_PREFIX_EN_NO_THINK,
  withVideoSlot,
} from '../prefix';
import { base64 } from '../encoding';
import { loadReference, type Reference } from '../voices/reference';
import type { ActivityAccess, SceneEvent, Tool } from './types';
export { base64 };
export function readText(steps: unknown) {
  return Array.isArray(steps)
    ? steps
        .filter((s) => s?.kind === 'text')
        .map((s) => s.text)
        .join('')
    : '';
}
// Some endpoints select reference audio by voice name, others use the audio we send. Send both.
export function referenceVoice({ scene, language }: ActivityAccess) {
  return scene === 'reading' ? 'zh' : language;
}
export function systemPrefix(access: ActivityAccess, video: boolean) {
  const { language } = access;
  if (access.input === 'camera') return language === 'en' ? JUDGE_PREFIX_EN : JUDGE_PREFIX_ZH;
  const prefix = language === 'zh' ? SYSTEM_PREFIX_ZH_NO_THINK : SYSTEM_PREFIX_EN_NO_THINK;
  return video ? withVideoSlot(prefix) : prefix;
}
export const ordinaryPrompt = 'Streaming Omni Conversation.';
// Trim older context when a long call reaches the limit.
const slidingWindow = {
  sliding_window_mode: 'kv_surgery',
  context_max_tokens: 131072,
  context_low_tokens: 114688,
  text_sink: 512,
  text_sliding_window: 512,
};
type Overrides = {
  onInput?: (kind: 'event' | 'tool_result', id: string, content: string) => void;
  ordinary?: boolean;
  prefix?: string;
  slices?: number;
  adaptive?: boolean;
  reference?: Reference;
};
export function init(
  access: ActivityAccess,
  video: boolean,
  prompt: string,
  tools: Tool[],
  overrides: Overrides = {},
) {
  const slices = overrides.slices ?? 2;
  const adaptive = video && overrides.adaptive;
  const { reference } = overrides;
  const vision = adaptive ? { strategy_hd: true, strategy_hd_max_slice_nums: slices } : {};
  if (overrides.ordinary) {
    return {
      type: 'session.init',
      payload: {
        voice: referenceVoice(access),
        ...(reference ? { ref_audio_base64: reference.pcm } : {}),
        system_prompt: overrides.prefix?.trim() || ordinaryPrompt,
        use_tts: true,
        config: { ...slidingWindow, ls_decision_mode: 'binary', speak_threshold: 0.3, ...vision },
        ...(video ? { max_slice_nums: adaptive ? 1 : slices } : {}),
      },
    };
  }
  const audio = reference && { source: 'base64', format: 'wav', data: reference.wav };
  const segments = [
    { kind: 'text', text: overrides.prefix?.trim() || systemPrefix(access, video) },
    ...(audio ? [{ kind: 'audio', audio }] : []),
    { kind: 'text', text: prompt },
  ];
  return {
    type: 'session.init',
    payload: {
      protocol_version: '5',
      voice: referenceVoice(access),
      ...(audio ? { tts_prompt_audio: audio } : {}),
      fc_duplex: true,
      generate_audio: true,
      system: { segments, ...(tools.length ? { tools } : {}) },
      config: {
        ...slidingWindow,
        ...vision,
        runtime: 'fc_duplex',
        sample_rate: 16000,
        max_spoken_tokens: 24,
        ...(access.scene === 'daily' || access.input === 'camera'
          ? {
              non_spoken_budget_while_listening: 45,
              non_spoken_budget_while_speaking: 25,
            }
          : {}),
        decode_mode: 'greedy',
        decoding_policy: 'constrained_decoding',
        auto_execute_tools: false,
      },
      ...(video && !adaptive ? { max_slice_nums: slices } : {}),
    },
  };
}
export async function openSession(
  access: ActivityAccess,
  video: boolean,
  prompt: string,
  tools: Tool[],
  signal: AbortSignal,
  receive: (e: SceneEvent) => void,
  fail: (e: Error) => void,
  log?: (line: string, kind: 'tool' | 'result') => void,
  overrides?: Overrides,
) {
  signal.throwIfAborted();
  const en = access.language === 'en';
  const reference = await loadReference(referenceVoice(access));
  signal.throwIfAborted();
  const url = new URL('/realtime', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('mode', video ? 'omni' : 'audio');
  const ws = new WebSocket(url);
  let closed = false,
    ready = false,
    seq = 0;
  const timeout = window.setTimeout(() => stop(Error(en ? 'Connection timed out' : '连接超时')), 90000);
  function send(data: object) {
    if (!closed && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }
  function close() {
    if (closed) return;
    clearTimeout(timeout);
    signal.removeEventListener('abort', close);
    if (ready) send({ type: 'session.close' });
    closed = true;
    ws.close();
  }
  function stop(error: Error) {
    if (!closed) {
      close();
      fail(error);
    }
  }
  signal.addEventListener('abort', close, { once: true });
  ws.onopen = () => send(init(access, video, prompt, tools, { ...overrides, reference }));
  ws.onclose = (e) =>
    stop(
      Error(
        (e.reason ? e.reason + ' · ' : '') +
          (en ? 'Disconnected. Check endpoint and key.' : '连接中断，请检查模型地址和 Key。'),
      ),
    );
  const seen = new Set<string>();
  ws.onmessage = ({ data }) => {
    if (closed) return;
    try {
      const e = JSON.parse(data);
      if (['error', 'session.failed', 'session.closed'].includes(e.type))
        return stop(Error(String(e.error?.code || e.code || e.reason || e.type)));
      if (e.type === 'session.created') {
        if (ready) return;
        ready = true;
        clearTimeout(timeout);
      }
      if (!ready) return;
      if (e.type === 'response.tool_call.done') {
        if (!e.tool_call_id || seen.has(e.tool_call_id)) return;
        seen.add(e.tool_call_id);
        log?.(
          String(e.call?.name) + ' ' + JSON.stringify(e.call?.arguments ?? {}).slice(0, 600),
          'tool',
        );
      }
      // Ordinary duplex splits text, audio and listening into separate events.
      if (overrides?.ordinary) {
        const kind =
          e.type === 'response.output.delta'
            ? e.kind
            : e.type === 'response.output_audio.delta'
              ? 'audio'
              : e.type === 'response.listen'
                ? 'listen'
                : e.type.split('response.output.delta/')[1];
        if (kind === 'listen') return receive({ ...e, type: 'response.spoken.end', reason: 'listen' });
        if (kind === 'audio' || kind === 'text') {
          return receive({
            ...e,
            type: 'response.spoken.delta',
            steps: kind === 'text' ? [{ kind: 'text', text: e.text ?? '' }] : [],
          });
        }
      }
      receive(e);
    } catch (e) {
      stop(e as Error);
    }
  };
  return {
    close,
    appendAudio({ audioBase64, videoFrame }: { audioBase64: string; videoFrame?: string }) {
      if (!ready || closed || (video && !videoFrame)) return;
      if (ws.bufferedAmount > 4194304) {
        stop(Error(en ? 'Network is too slow' : '网络传输过慢'));
        return;
      }
      const input_id = 'input_' + String(seq++).padStart(6, '0');
      send({
        type: 'input.append',
        input: {
          input_id,
          ...(overrides?.ordinary ? { audio: audioBase64 } : { audio_base64: audioBase64 }),
          ...(video ? { video_frames: [videoFrame] } : {}),
        },
      });
      return input_id;
    },
    sendToolResult({ toolCallId, content }: { toolCallId: string; content: string; ok?: boolean }) {
      send({ type: 'input.tool_result', tool_call_id: toolCallId, content });
      overrides?.onInput?.('tool_result', toolCallId, content);
      log?.(content.slice(0, 600), 'result');
    },
    sendStandaloneEvent({ eventId, content }: { eventId: string; content: string }) {
      send({ type: 'input.standalone_event', event_id: eventId, content });
      overrides?.onInput?.('event', eventId, content);
    },
  };
}
export type Client = Awaited<ReturnType<typeof openSession>>;
