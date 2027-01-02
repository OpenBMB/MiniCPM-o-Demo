import { readText } from './scenes/realtime';
import type { SceneEvent } from './scenes/types';

type InputKind = 'event' | 'tool_result';
type Action = { kind: 'think' | 'tool_call'; id?: string; name: string; text: string };
export interface Unit {
  key: string;
  connection: number;
  index: number;
  inputs: { kind: InputKind; text: string }[];
  spoken: string;
  spokenReason?: string;
  actions: Action[];
  actionReason?: string;
  committed: boolean;
}
type Frame = SceneEvent & {
  standalone_events?: unknown;
  tool_events?: unknown;
  delta?: unknown;
  full_text?: unknown;
};

const limit = 120;
const clip = (value: unknown) => (typeof value === 'string' ? value.slice(0, 2048) : '');

// Keep only display text. Never retain the frame itself or its media payloads.
function inputText(value: unknown) {
  if (typeof value !== 'string') return '';
  if (value.length > 65536) return '…';
  const clean = (text: string) =>
    text
      .replace(/data:(audio|video|image)\/[^\s"']+/gi, '…')
      .replace(/(https?:\/\/)[^\s/?#]+@/gi, '$1')
      .replace(
        /([?&][\w.-]*(?:key|token|sig|signature|auth|password|secret|credential)=)[^&\s"']+/gi,
        '$1…',
      );
  try {
    return clip(
      JSON.stringify(JSON.parse(value), (key, item) => {
        if (
          /^(?:audio|video_frames|image|base64)$|token|api_?key|password|authorization|secret|_base64$/i.test(
            key,
          )
        )
          return '…';
        return typeof item === 'string' ? clean(item) : item;
      }),
    );
  } catch {
    return clip(clean(value));
  }
}

function addAction(actions: Action[], frame: Frame, kind: Action['kind']) {
  const id = frame.tool_call_id;
  const next = actions.slice();
  let i = next.length - 1;
  if (frame.type.endsWith('.begin')) i = -1;
  while (i >= 0 && (next[i].kind !== kind || next[i].id !== id)) i--;
  const prior = next[i];
  const args = frame.call?.arguments;
  const delta = readText(frame.steps) || clip(frame.delta);
  let text = clip((prior?.text ?? '') + delta);
  if (frame.type === 'response.think.end') text = clip(frame.full_text).trim() || text;
  if (!text && frame.type === 'response.tool_call.done' && args != null)
    text = inputText(typeof args === 'string' ? args : JSON.stringify(args));
  next[i < 0 ? next.length : i] = { kind, id, text, name: clip(frame.call?.name) || prior?.name || '' };
  return next.slice(-20);
}

export function createUnitLog(publish: (units: Unit[]) => void) {
  let connection = 0;
  let units: Unit[] = [];
  const pending = new Map<string, string>();

  function input(kind: InputKind, id: string, content: string) {
    pending.set(kind + id, inputText(content));
    if (pending.size > limit) pending.delete(pending.keys().next().value!);
  }

  function resolve(kind: InputKind, events: unknown): Unit['inputs'] {
    if (!Array.isArray(events)) return [];
    return events.slice(0, 20).flatMap((event) => {
      const id = kind === 'event' ? event?.event_id : event?.tool_call_id;
      if (typeof id !== 'string') return [];
      const text = pending.get(kind + id) ?? inputText(event.content);
      pending.delete(kind + id);
      return [{ kind, text }];
    });
  }

  function receive(frame: Frame) {
    const { type, unit_index: index } = frame;
    // Ending screen sharing opens a new connection with its own Unit numbering.
    if (type === 'session.created') {
      connection++;
      pending.clear();
      return;
    }
    if (!Number.isSafeInteger(index) || index < 0) return;
    const key = connection + ':' + index;
    const previous = units.find((unit) => unit.key === key);
    const unit: Unit = previous
      ? { ...previous }
      : {
          key,
          connection,
          index,
          inputs: [],
          actions: [],
          spoken: '',
          committed: false,
        };
    switch (type) {
      case 'response.unit.started':
        unit.inputs = [
          ...resolve('event', frame.standalone_events),
          ...resolve('tool_result', frame.tool_events),
        ];
        break;
      case 'response.spoken.delta':
        unit.spoken = clip(unit.spoken + readText(frame.steps));
        break;
      case 'response.spoken.end':
        unit.spokenReason = clip(frame.reason);
        break;
      case 'response.non_spoken.end':
        unit.actionReason = clip(frame.reason);
        break;
      case 'response.unit.committed':
        unit.committed = true;
        break;
      default: {
        const match = /^response\.(think|tool_call)\.(begin|delta|end|done)$/.exec(type);
        if (!match) return;
        unit.actions = addAction(unit.actions, frame, match[1] as Action['kind']);
      }
    }
    units = previous
      ? units.map((item) => (item === previous ? unit : item))
      : [...units, unit].sort((a, b) => a.connection - b.connection || a.index - b.index).slice(-limit);
    publish(units);
  }
  return { receive, input };
}

function listening(unit: Unit) {
  return (
    unit.committed &&
    !unit.inputs.length &&
    !unit.actions.length &&
    !unit.spoken &&
    (!unit.spokenReason || unit.spokenReason === 'listen')
  );
}

export function groupUnits(units: Unit[]) {
  const groups: Unit[][] = [];
  for (const unit of units) {
    if (!unit.committed && !unit.spoken && !unit.inputs.length && !unit.actions.length) continue;
    const last = groups.at(-1);
    const prev = last?.at(-1);
    if (
      last &&
      prev &&
      prev.connection === unit.connection &&
      prev.index + 1 === unit.index &&
      listening(prev) &&
      listening(unit)
    )
      last.push(unit);
    else groups.push([unit]);
  }
  return groups;
}
