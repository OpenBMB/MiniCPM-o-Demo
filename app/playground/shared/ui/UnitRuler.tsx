import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UnitRecord } from '../session/types';
import { UnitCard } from './UnitView';
import { t } from '../i18n';

/** 每个横条占的高度（和 styles.css 里 .unit-tick 的高度一致），用来从滚动位置算出选中的是哪一条。 */
const TICK_PITCH = 10;

/**
 * 会话区左边的 Unit 刻度：一个 Unit 一根横条，按时间从上到下。
 * - 区域最高为会话区的一半，横条多了可以用鼠标滚轮上下滑动；
 * - 没有人动它时一直停在最底部，新 Unit 来了跟着往下走，最后一根加粗加长；
 * - 用户往上滑时，停在可视区域最下面那一根加粗加长；滑回最底部又恢复跟随；
 * - 点一根横条，旁边浮出那个 Unit 的卡片（和「Unit」面板里的一样）；点卡片以外的地方（或按 Esc）才收起；
 * - 卡片开着时刻度暂停自动滚动：新 Unit 照常加在列表最后，但不滚到底；卡片收起后，再有新 Unit 才恢复跟随滚到底。
 */
export function UnitRuler({ units, overVideo = false }: { units: UnitRecord[]; overVideo?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const peekBox = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  // 用户滑动后选中的那一根（units 里的下标）；null 表示跟随最后一根。
  const [focus, setFocus] = useState<number | null>(null);
  // 点开的那一根：它在 units 里的下标，以及它在本区域里的纵向位置。
  const [peek, setPeek] = useState<{ index: number; center: number } | null>(null);
  const [shift, setShift] = useState(0);
  const count = units.length;
  const paused = peek !== null;

  // 跟随时，新 Unit 来了就滚到底；卡片开着时不滚（只是加在最后）。
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && follow.current && !paused) box.scrollTop = box.scrollHeight;
    // 只在 Unit 数量变化时滚；卡片收起本身不触发滚动，等下一个新 Unit 再滚。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  // 卡片开着时：点卡片和横条以外的任何地方、或按 Esc，就收起卡片；收起后恢复跟随，下一个新 Unit 来了再滚到底。
  useEffect(() => {
    if (!paused) return;
    const close = () => {
      follow.current = true;
      setFocus(null);
      setPeek(null);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (peekBox.current?.contains(target)) return;
      // 点到另一根横条由它自己的 onClick 切换卡片，这里不收起
      if (scroller.current?.contains(target) && (target as Element).closest?.('.unit-tick')) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [paused]);

  function onScroll() {
    const box = scroller.current;
    if (!box) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight <= 2;
    // 卡片开着时用户自己滑动不改变跟随状态（收起后统一恢复跟随）
    if (!paused) follow.current = atBottom;
    if (atBottom) return setFocus(null);
    // 可视区域里最下面那一根（完整露出来的）
    const last = Math.floor((box.scrollTop + box.clientHeight) / TICK_PITCH) - 1;
    setFocus(Math.max(0, Math.min(count - 1, last)));
  }

  function open(index: number, tick: HTMLElement) {
    const area = root.current?.getBoundingClientRect();
    const rect = tick.getBoundingClientRect();
    if (!area) return;
    setShift(0);
    setPeek({ index, center: rect.top + rect.height / 2 - area.top });
  }

  // 浮出的卡片不超出会话区（上下各留 12px）。
  useLayoutEffect(() => {
    const card = peekBox.current;
    const stage = root.current?.closest('.stage-left');
    if (!card || !stage) return;
    const bounds = stage.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    let move = 0;
    if (rect.top < bounds.top + 12) move = bounds.top + 12 - rect.top;
    else if (rect.bottom > bounds.bottom - 12) move = bounds.bottom - 12 - rect.bottom;
    if (move) setShift((value) => value + move);
  }, [peek]);

  if (!count) return null;
  const active = focus ?? count - 1;
  const peeked = peek ? units[peek.index] : undefined;
  return (
    <div className={`unit-ruler ${overVideo ? 'over-video' : ''}`} ref={root}>
      <div
        className="unit-ruler-scroll"
        ref={scroller}
        onScroll={onScroll}
        role="list"
        aria-label={t('Unit 刻度')}
      >
        {units.map((unit, index) => (
          <button
            type="button"
            role="listitem"
            key={unit.index}
            className={`unit-tick ${index === active ? 'active' : ''} ${peek?.index === index ? 'peeked' : ''}`}
            aria-label={`U${unit.index}`}
            title={`U${unit.index}`}
            onClick={(event) => open(index, event.currentTarget)}
          />
        ))}
      </div>
      {peeked && peek && (
        <div
          className="unit-peek"
          ref={peekBox}
          style={{ top: peek.center + shift }}
          aria-live="polite"
        >
          <UnitCard unit={peeked} peek />
        </div>
      )}
    </div>
  );
}
