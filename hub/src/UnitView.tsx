import { memo, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Brain, ChevronDown, Ear, MessageSquareText, Volume2, Wrench } from 'lucide-react';
import { groupUnits, type Unit } from './units';
import './units.css';

const icons = { listen: Ear, speak: Volume2, think: Brain, tool_call: Wrench };
const colors = { listen: '#3b82f6', speak: '#10b981', think: 'var(--purple)', tool_call: '#f59e0b' };
type Activity = keyof typeof icons;
type Props = { units: Unit[]; en: boolean };

function activities(unit: Unit) {
  const kinds = new Set<Activity>();
  if (unit.spoken || (unit.spokenReason && unit.spokenReason !== 'listen')) kinds.add('speak');
  unit.actions.forEach((action) => kinds.add(action.kind));
  if (!kinds.size) kinds.add('listen');
  return [...kinds];
}

function stripe(kinds: Activity[], horizontal = false) {
  if (kinds.length === 1) return colors[kinds[0]];
  const fade = horizontal ? '3%' : '2px';
  const stops = kinds.map((kind, i) => {
    const start = (i * 100) / kinds.length,
      end = ((i + 1) * 100) / kinds.length;
    return colors[kind] + ' calc(' + start + '% + ' + fade + ') calc(' + end + '% - ' + fade + ')';
  });
  return 'linear-gradient(' + (horizontal ? '90deg' : '180deg') + ', ' + stops.join(', ') + ')';
}

function Detail({ text, en, speech = false }: { text: string; en: boolean; speech?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, expand] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (expanded) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);
  return (
    <>
      <div
        ref={ref}
        className={speech ? 'unit-speech' : 'unit-code'}
        data-clamp={!expanded || undefined}
      >
        {text}
      </div>
      {long && (
        <button className="unit-expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? (en ? 'Collapse' : '收起') : en ? 'Expand' : '展开'}
          <ChevronDown size={12} />
        </button>
      )}
    </>
  );
}

const UnitCard = memo(function UnitCard({
  unit,
  active,
  en,
}: {
  unit: Unit;
  active: boolean;
  en: boolean;
}) {
  const kinds = activities(unit);
  return (
    <article className="unit-card" data-activity={kinds.join(' ')}>
      <i className="unit-stripe" style={{ background: stripe(kinds) }} />
      <header>
        <strong>Unit {unit.index}</strong>
        {kinds.map((kind) => {
          const Icon = icons[kind];
          return (
            <span key={kind}>
              <Icon size={12} />
              {kind}
            </span>
          );
        })}
        {active && !unit.committed && <span className="unit-live">{en ? 'In progress' : '进行中'}</span>}
      </header>
      <dl>
        <dt>input_event</dt>
        <dd>
          {unit.inputs.length
            ? unit.inputs.map((input, i) => (
                <div key={i}>
                  <code>{input.kind}</code>
                  {input.text && <Detail en={en} text={input.text} />}
                </div>
              ))
            : '—'}
        </dd>
        <dt>ai_spoken</dt>
        <dd>
          {unit.spoken && <Detail en={en} text={unit.spoken} speech />}
          {unit.spokenReason && <small>{unit.spokenReason}</small>}
          {!unit.spoken && !unit.spokenReason && '—'}
        </dd>
        <dt>ai_non_spoken</dt>
        <dd>
          {unit.actions.map((action, i) => (
            <div key={i}>
              <code>
                {action.kind}
                {action.name && ' · ' + action.name}
              </code>
              <Detail en={en} text={action.text || '…'} />
            </div>
          ))}
          {unit.actionReason && <small>{unit.actionReason}</small>}
          {!unit.actions.length && !unit.actionReason && '—'}
        </dd>
      </dl>
    </article>
  );
});

export function UnitView({ units, en, live }: Props & { live: boolean }) {
  const groups = groupUnits(units);
  const connection = units.at(-1)?.connection;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const lastTop = useRef(0);
  const [following, follow] = useState(true);
  function toBottom() {
    const el = scroller.current!;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }
  useLayoutEffect(() => follow(true), [connection]);
  useLayoutEffect(() => {
    if (following) toBottom();
  }, [units, following]);
  useLayoutEffect(() => {
    // Expand controls and text wrapping can change height after the frame was rendered.
    if (!following) return;
    const observer = new ResizeObserver(toBottom);
    observer.observe(content.current!);
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, [following]);
  return (
    <div className="unit-view">
      <div
        className="unit-list"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.clientHeight - el.scrollTop < 48) follow(true);
          else if (el.scrollTop < lastTop.current) follow(false);
          lastTop.current = el.scrollTop;
        }}
      >
        <div ref={content} className="unit-content">
          {!groups.length && (
            <div className="empty-log">
              <MessageSquareText />
              {en ? 'No Unit records for this session' : '当前会话没有 Unit 记录'}
            </div>
          )}
          {groups.map((group) => {
            const first = group[0];
            const cards = group.map((unit) => (
              <UnitCard
                key={unit.key}
                unit={unit}
                en={en}
                active={live && unit.connection === connection}
              />
            ));
            if (group.length < 3) return cards;
            return (
              <details className="unit-group" key={first.key}>
                <summary>
                  <i className="unit-stripe" style={{ background: colors.listen }} />
                  <Ear size={14} />
                  Unit {first.index}–{group.at(-1)!.index} · {en ? 'Listening' : '聆听'}
                  <ChevronDown size={14} />
                </summary>
                {cards}
              </details>
            );
          })}
        </div>
      </div>
      {!following && (
        <button className="unit-follow" onClick={() => follow(true)}>
          <ArrowDown size={14} />
          {en ? 'Back to latest' : '回到最新'}
        </button>
      )}
    </div>
  );
}

export function UnitRuler({ units, en }: Props) {
  const [selected, select] = useState<Unit>();
  const recent = units.slice(-12);
  const index = recent.findIndex((unit) => unit.key === selected?.key);
  // Keep a selected card readable after the tick scrolls out of the recent window.
  const current = units.find((unit) => unit.key === selected?.key) ?? selected;
  const y = Math.max(0, Math.min(index * 21 - 24, (recent.length - 5) * 21));
  if (!recent.length) return null;
  return (
    <div
      className="unit-ruler"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) select(undefined);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && current) {
          e.stopPropagation();
          select(undefined);
        }
      }}
    >
      {recent.map((unit) => (
        <button
          key={unit.key}
          aria-label={'Unit ' + unit.index}
          aria-pressed={unit === current}
          data-active={!!(unit.spoken || unit.actions.length)}
          onClick={() => select(unit === current ? undefined : unit)}
        >
          <i style={{ background: stripe(activities(unit), true) }} />
        </button>
      ))}
      {current && (
        <div className="unit-peek" style={{ transform: 'translateY(' + y + 'px)' }} tabIndex={0}>
          <UnitCard
            key={current.key}
            unit={current}
            active={current.connection === units.at(-1)?.connection}
            en={en}
          />
        </div>
      )}
    </div>
  );
}
