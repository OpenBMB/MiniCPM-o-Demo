import { useLayoutEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Ear, Mic, MicOff, Orbit, Search } from 'lucide-react';
import { useOrbCanvas } from './useOrbCanvas';
import type { OrbState } from './orbMotion';
import type { Turn } from './turn';
import './orb.css';

type State = Turn | 'idle';
const cues = {
  listening: [Ear, '聆听中', 'Listening'],
  settling: [Mic, '聆听中', 'Hearing you…'],
  speaking: [AudioLines, '正在回复', 'Speaking'],
  thinking: [Orbit, '思考中…', 'Thinking…'],
  tooling: [Search, '正在查询…', 'Using tools…'],
  muted: [MicOff, '麦克风已静音', 'Mic muted'],
} as const;

export function Cue({ turn, en }: { turn: Turn; en: boolean }) {
  const [Icon, zh, eng] = cues[turn];
  return (
    <div className="turn-cue" data-turn={turn} role="status">
      <Icon size={14} />
      {en ? eng : zh}
    </div>
  );
}

function Fallback({ state }: { state: OrbState }) {
  const [loaded, setLoaded] = useState<OrbState>();
  return (
    <>
      {loaded !== state && (
        <img
          alt=""
          key={loaded ?? 'still'}
          src={loaded ? '/' + loaded + '.webp' : '/' + state + '-still.webp'}
        />
      )}
      <img
        alt=""
        key={state}
        src={'/' + state + '.webp'}
        onLoad={({ currentTarget: el }) => {
          const fade = el.animate?.([{ opacity: 0 }, { opacity: 1 }], 260);
          if (!fade) setLoaded(state);
          else
            fade.onfinish = () => {
              if (el.isConnected) setLoaded(state);
            };
        }}
      />
    </>
  );
}

type Slot = RefObject<HTMLDivElement | null>;
export function VoiceOrb({
  turn,
  slot,
  en,
  restore,
  actionLabel,
}: {
  turn: State;
  slot: Slot;
  en: boolean;
  restore?: () => void;
  actionLabel?: string;
}) {
  const state: OrbState =
    turn === 'speaking'
      ? 'speaking'
      : turn === 'thinking' || turn === 'tooling'
        ? 'querying'
        : turn === 'idle' || turn === 'muted'
          ? 'idle'
          : 'listening';
  const { canvas, surface } = useOrbCanvas(state);
  // Keep one WebGL context and clock while the stage gives way to video or a result card.
  const [host] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    const target = slot.current;
    if (!target) return;
    host.className = 'ribbon';
    target.appendChild(host);
    return () => host.remove();
  }, [host, slot]);
  const label = actionLabel ?? (en ? 'Back to conversation' : '返回对话');
  return createPortal(
    <>
      <canvas
        ref={canvas}
        data-renderer={surface}
        data-state={state}
        data-turn={turn}
        aria-hidden="true"
      />
      {surface === 'webp' ? (
        <Fallback state={state} />
      ) : (
        surface !== 'webgl2' && <img alt="" src={'/' + state + '-still.webp'} />
      )}
      {restore && <button aria-label={label} title={label} onClick={restore} />}
    </>,
    host,
  );
}
