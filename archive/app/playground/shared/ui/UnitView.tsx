import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Ear, Volume2 } from 'lucide-react';
import type { UnitAction, UnitInput, UnitRecord } from '../session/types';
import { FollowScroll } from './Transcript';
import { t } from '../i18n';

/** 什么都没发生的 Unit：没有输入事件、没说话、non-spoken 槽也没动作。连续几个这样的 Unit 折成一行。 */
function idle(unit: UnitRecord) {
  return (
    !unit.inputs.length &&
    !unit.spoken &&
    !unit.actions.length &&
    (unit.spokenReason === 'listen' || (!unit.spokenReason && unit.committed))
  );
}

/** 一段文字默认只露开头几行，确实被截掉时右下角出现「展开」；点文字本身也能展开 / 收起。 */
function Clamp({
  text,
  lines = 2,
  className = '',
}: {
  text: string;
  lines?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (open) return;
      setClipped(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  const toggle = clipped || open;
  return (
    <div className={`uv-clamp ${open ? 'open' : ''} ${toggle ? 'toggle' : ''}`}>
      <div
        ref={ref}
        className={`uv-text ${className}`}
        style={open ? undefined : ({ '--uv-lines': lines } as React.CSSProperties)}
        onClick={toggle ? () => setOpen(!open) : undefined}
      >
        {text}
      </div>
      {toggle && (
        <button type="button" className="uv-more" onClick={() => setOpen(!open)}>
          {open ? t('收起') : t('展开')}
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  );
}

function InputRow({ input }: { input: UnitInput }) {
  return (
    <div className="uv-entry">
      <span className="uv-tag input">
        {input.kind === 'tool_result' ? 'tool_result' : 'event'}
        {input.name && <b>{input.name}</b>}
      </span>
      {input.text ? (
        <Clamp text={input.text} className="mono" />
      ) : (
        <span className="uv-dim">—</span>
      )}
    </div>
  );
}

function ActionRow({ action }: { action: UnitAction }) {
  const body = action.text || (action.done ? '' : '…');
  return (
    <div className={`uv-entry ${action.error ? 'error' : ''}`}>
      <span className={`uv-tag ${action.kind}`}>
        {action.continued && <i title={t('从上一个 Unit 延续')}>↳</i>}
        {action.kind}
        {action.name && <b>{action.name}</b>}
        {!action.done && <span className="uv-live" aria-label={t('进行中')} />}
      </span>
      {body ? (
        <Clamp text={body} className={action.kind === 'tool_call' ? 'mono' : ''} />
      ) : (
        <span className="uv-dim">—</span>
      )}
      {action.error && <span className="uv-error">{action.error}</span>}
    </div>
  );
}

/** 这个 Unit 里用户在做什么：麦克风听到人声、静音、暂停，或者在等。 */
function userStatus(unit: UnitRecord) {
  switch (unit.user) {
    case 'speaking':
      return { text: t('说话中'), active: true };
    case 'muted':
      return { text: t('已静音'), active: false };
    case 'paused':
      return { text: t('已暂停'), active: false };
    case 'idle':
      return { text: t('等待中'), active: false };
    default:
      return { text: '—', active: false };
  }
}

/** 这个 Unit 里模型在做什么：说话优先，其次工具调用、思考，都没有就是在听。 */
function modelStatus(unit: UnitRecord) {
  if (unit.spoken) return { text: t('回答中'), active: true };
  if (unit.actions.some((action) => action.kind === 'tool_call'))
    return { text: t('调用工具中'), active: true };
  if (unit.actions.some((action) => action.kind === 'think'))
    return { text: t('思考中'), active: true };
  return { text: t('聆听中'), active: false };
}

function clock(at: number) {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function StatusTile({ who, status }: { who: string; status: { text: string; active: boolean } }) {
  return (
    <div className={`uv-status ${status.active ? 'active' : ''}`}>
      <span className="uv-status-who">{who}</span>
      <span className="uv-status-text">{status.text}</span>
    </div>
  );
}

/**
 * 一个 Unit 一张卡：顶上是序号与决策，下面三行分别是输入事件、说出的话、非语音动作。
 * peek：Unit 刻度点开的浮出卡片，多一行「用户 / 模型」当前状态和底部时间。
 */
export function UnitCard({ unit, peek = false }: { unit: UnitRecord; peek?: boolean }) {
  const lane = unit.spokenReason
    ? unit.spokenReason === 'listen'
      ? 'listen'
      : 'speak'
    : unit.spoken
      ? 'speak'
      : '';
  return (
    <article className={`uv-unit ${lane} ${unit.committed ? '' : 'running'} ${peek ? 'peek' : ''}`}>
      <header className="uv-head">
        <span className="uv-index">U{peek ? String(unit.index).padStart(2, '0') : unit.index}</span>
        {lane === 'listen' && (
          <span className="uv-lane">
            {!peek && <Ear size={11} />}
            listen
          </span>
        )}
        {lane === 'speak' && (
          <span className="uv-lane speak">
            {!peek && <Volume2 size={11} />}
            speak
            {unit.spokenReason && unit.spokenReason !== 'slot_end' ? ` · ${unit.spokenReason}` : ''}
          </span>
        )}
        {unit.actionReason && (
          <span
            className="uv-reason"
            title={
              unit.actionReason === 'budget_reached'
                ? t('非语音内容写满了这个 Unit 的额度，下个 Unit 接着写，属正常情况。')
                : undefined
            }
          >
            {unit.actionReason}
          </span>
        )}
        {!unit.committed && <span className="uv-live" aria-label={t('进行中')} />}
      </header>
      {peek && (
        <div className="uv-status-row">
          <StatusTile who={t('用户')} status={userStatus(unit)} />
          <StatusTile who={t('模型')} status={modelStatus(unit)} />
        </div>
      )}
      <div className="uv-slots">
        <div className="uv-slot">
          <span className="uv-slot-name">input_event</span>
          <div className="uv-slot-body">
            {unit.inputs.length ? (
              unit.inputs.map((input) => <InputRow key={input.id} input={input} />)
            ) : (
              <span className="uv-dim">—</span>
            )}
          </div>
        </div>
        <div className="uv-slot">
          <span className="uv-slot-name">ai_spoken</span>
          <div className="uv-slot-body">
            {unit.spoken ? (
              <Clamp text={unit.spoken} lines={3} className="speech" />
            ) : (
              <span className="uv-dim">{lane === 'listen' ? 'listen' : '—'}</span>
            )}
          </div>
        </div>
        <div className="uv-slot">
          <span className="uv-slot-name">ai_non_spoken</span>
          <div className="uv-slot-body">
            {unit.actions.length ? (
              unit.actions.map((action, i) => (
                <ActionRow key={`${action.callId || action.kind}-${i}`} action={action} />
              ))
            ) : (
              <span className={peek && unit.actionReason === 'no_action' ? 'uv-none' : 'uv-dim'}>
                {unit.actionReason === 'no_action' ? 'no_action' : '—'}
              </span>
            )}
          </div>
        </div>
      </div>
      {peek && (
        <footer className="uv-foot">
          {unit.committed ? t('历史 Unit') : t('当前 Unit')}
          {unit.startedAt ? ` · ${clock(unit.startedAt)}` : ''}
        </footer>
      )}
    </article>
  );
}

type Row = { kind: 'unit'; unit: UnitRecord } | { kind: 'run'; units: UnitRecord[] };

/** 连续三个以上「只在听、没动作」的 Unit 折成一行，点开才逐个展示；正在进行的那个永远单独显示。 */
function groupRows(units: UnitRecord[]): Row[] {
  const rows: Row[] = [];
  let run: UnitRecord[] = [];
  const flush = () => {
    if (run.length >= 3) rows.push({ kind: 'run', units: run });
    else for (const unit of run) rows.push({ kind: 'unit', unit });
    run = [];
  };
  for (const unit of units) {
    if (idle(unit) && unit.committed) run.push(unit);
    else {
      flush();
      rows.push({ kind: 'unit', unit });
    }
  }
  flush();
  return rows;
}

/** 刚开始、还什么内容都没有的 Unit 先不画：等它说了话、有了动作，或者结束后并进「在听」那一行，免得先闪一下再被收起。 */
function visible(unit: UnitRecord) {
  return (
    unit.committed || unit.inputs.length > 0 || Boolean(unit.spoken) || unit.actions.length > 0
  );
}

/** Unit 视图：按时间顺序列出每个 Unit 收到的输入事件、说出的话和非语音动作，看模型每一秒的裸输出。 */
export function UnitView({ units, empty }: { units: UnitRecord[]; empty: ReactNode }) {
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const shown = units.filter(visible);
  const rows = groupRows(shown);
  return (
    <FollowScroll deps={units} empty={shown.length ? null : empty} className="unit-view">
      <div className="uv-list" aria-live="polite">
        {rows.map((row) =>
          row.kind === 'unit' ? (
            <UnitCard key={row.unit.index} unit={row.unit} />
          ) : opened.has(row.units[0].index) ? (
            row.units.map((unit) => <UnitCard key={unit.index} unit={unit} />)
          ) : (
            <button
              type="button"
              key={`run-${row.units[0].index}`}
              className="uv-run"
              onClick={() => setOpened((all) => new Set(all).add(row.units[0].index))}
            >
              <span className="uv-index">
                U{row.units[0].index}–U{row.units[row.units.length - 1].index}
              </span>
              <Ear size={11} />
              <span>{t('{n} 个 Unit 在听，没有动作', { n: row.units.length })}</span>
              <ChevronDown size={13} />
            </button>
          ),
        )}
      </div>
    </FollowScroll>
  );
}
