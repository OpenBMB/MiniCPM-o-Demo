import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { t } from '../i18n';
import type { SessionCadenceEvent } from '../session/types';

const LIVE_WINDOW_MS = 30_000;
const PIXELS_PER_MS = 0.12;
const LABEL_WIDTH = 76;

function elapsed(ms: number) {
  if (ms < 1_000) return `${Math.max(0, Math.round(ms))} ms`;
  const seconds = ms / 1_000;
  return seconds < 60 ? `${seconds.toFixed(1)} s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

function eventTitle(event: SessionCadenceEvent, origin: number, previousAt?: number) {
  const side = event.kind === 'input' ? t('浏览器输入') : t('收到 Unit 结果');
  const unit = event.unitIndex == null ? '' : ` · Unit ${event.unitIndex}`;
  const id = event.inputId ? ` · ${event.inputId}` : '';
  const gap = previousAt == null ? '' : ` · ${t('距上一事件')} ${elapsed(event.at - previousAt)}`;
  return `${side}${unit}${id}${gap} · ${t('会话开始后')} ${elapsed(event.at - origin)}`;
}

function CadencePlot({ events, expanded, compact = false, compactScale = 1 / 15 }: { events: SessionCadenceEvent[]; expanded: boolean; compact?: boolean; compactScale?: number }) {
  const scroll = useRef<HTMLDivElement>(null);
  const ordered = useMemo(() => [...events].sort((a, b) => a.at - b.at || a.id - b.id), [events]);
  const latest = ordered.at(-1)?.at ?? 0;
  const first = ordered[0]?.at ?? latest;
  const start = expanded ? first : Math.max(first, latest - LIVE_WINDOW_MS);
  const end = Math.max(latest, start + 1_000);
  const duration = Math.max(end - start, 1_000);
  // The header strip is intentionally denser; the maximized view keeps the
  // original scale so long delays remain easy to inspect.
  const pixelsPerMs = compact ? PIXELS_PER_MS * Math.max(0.01, Math.min(1, compactScale)) : PIXELS_PER_MS;
  const width = Math.max(760, Math.min(300_000, duration * pixelsPerMs + LABEL_WIDTH + 12));
  const visible = ordered.filter((event) => event.at >= start - 1 && event.at <= end + 1);
  const ticks = [];
  const tickStep = duration <= 15_000 ? 2_000 : duration <= 60_000 ? 5_000 : 10_000;
  for (let at = Math.ceil(start / tickStep) * tickStep; at <= end; at += tickStep) ticks.push(at);

  useEffect(() => {
    if (expanded || !scroll.current) return;
    scroll.current.scrollLeft = scroll.current.scrollWidth;
  }, [expanded, events.length, latest]);

  return (
    <div className={`session-cadence-scroll ${expanded ? 'expanded' : ''}`} ref={scroll}>
      <div className="session-cadence-plot" style={{ width }}>
        <div className="session-cadence-axis" aria-hidden="true">
          {ticks.map((at) => (
            <span key={at} style={{ left: LABEL_WIDTH + (at - start) * pixelsPerMs }}>
              {elapsed(at - first)}
            </span>
          ))}
        </div>
        <div className="session-cadence-track result-track">
          <strong>{t('收到结果')}</strong>
          <div className="session-cadence-lane">
            {visible.filter((event) => event.kind === 'result').map((event, index, resultEvents) => {
              const previous = resultEvents[index - 1]?.at;
              return (
                <button
                  type="button"
                  className="session-cadence-mark result"
                  key={event.id}
                  style={{ left: LABEL_WIDTH + Math.max(0, (event.at - start) * pixelsPerMs) }}
                  title={eventTitle(event, first, previous)}
                  aria-label={eventTitle(event, first, previous)}
                />
              );
            })}
          </div>
        </div>
        <div className="session-cadence-track input-track">
          <strong>{t('浏览器输入')}</strong>
          <div className="session-cadence-lane">
            {visible.filter((event) => event.kind === 'input').map((event, index, inputEvents) => {
              const previous = inputEvents[index - 1]?.at;
              return (
                <button
                  type="button"
                  className="session-cadence-mark input"
                  key={event.id}
                  style={{ left: LABEL_WIDTH + Math.max(0, (event.at - start) * pixelsPerMs) }}
                  title={eventTitle(event, first, previous)}
                  aria-label={eventTitle(event, first, previous)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SessionCadenceBoard({
  events,
  active,
  compact = false,
  compactScale = 1 / 15,
}: {
  events: SessionCadenceEvent[];
  active: boolean;
  /** Compact header strip used beside the network status indicator. */
  compact?: boolean;
  /** Horizontal time scale for the compact strip, relative to the expanded view. */
  compactScale?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [expanded]);

  const inputCount = events.filter((event) => event.kind === 'input').length;
  const resultCount = events.filter((event) => event.kind === 'result').length;
  const title = t('会话时序');
  return (
    <>
      <section className={`session-cadence-board ${active ? 'active' : ''} ${compact ? 'compact' : ''}`} aria-label={title}>
        <header className="session-cadence-header">
          <div>
            <strong>{title}</strong>
            <span>{t('下排是浏览器输入，上排是收到的 Unit 结果')}</span>
          </div>
          <div className="session-cadence-actions">
            <span className="session-cadence-counts">
              {t('{inputs} 输入 · {results} 结果', { inputs: inputCount, results: resultCount })}
            </span>
            <button type="button" className="session-cadence-expand" onClick={() => setExpanded(true)} disabled={!events.length}>
              <Maximize2 size={14} />
              {t('最大化')}
            </button>
          </div>
        </header>
        {events.length ? (
          <CadencePlot events={events} expanded={false} compact={compact} compactScale={compactScale} />
        ) : (
          <p className="session-cadence-empty">{active ? t('等待浏览器输入和 Unit 结果…') : t('开始会话后显示时序。')}</p>
        )}
      </section>
      {expanded && (
        <div className="session-cadence-overlay" role="dialog" aria-modal="true" aria-label={title}>
          <section className="session-cadence-modal">
            <header className="session-cadence-modal-header">
              <div>
                <strong>{title}</strong>
                <span>{t('完整会话历史')}</span>
              </div>
              <button type="button" className="session-cadence-close" onClick={() => setExpanded(false)} aria-label={t('关闭')}>
                <X size={18} />
              </button>
            </header>
            <CadencePlot events={events} expanded />
          </section>
        </div>
      )}
    </>
  );
}
