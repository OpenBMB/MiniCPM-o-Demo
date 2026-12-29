import { useEffect, useRef, type ReactNode } from 'react';
import type { CaseDefinition } from '../shared/session/types';
import { t } from '../shared/i18n';

/** Keep the display size stable and fit selectable guide text inside it. */
export function GalleryFocus({
  definition,
  children,
  composer,
}: {
  definition: CaseDefinition;
  children: ReactNode;
  composer?: ReactNode;
}) {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = scene.current;
    if (!node) return;
    let frame = 0;
    let disposed = false;
    let guide: HTMLElement | null = null;
    let parent: HTMLElement | null = null;
    const fit = () => {
      const next = node.querySelector<HTMLElement>('.gallery-guide');
      if (next !== guide) {
        if (guide) resize.unobserve(guide);
        if (parent) resize.unobserve(parent);
        guide = next;
        parent = guide?.parentElement || null;
        if (guide) resize.observe(guide);
        if (parent) resize.observe(parent);
      }
      if (!guide || !parent || !guide.offsetWidth || !guide.offsetHeight) return;
      const scale = Math.max(
        0,
        Math.min(
          1,
          (parent.clientWidth - 8) / guide.offsetWidth,
          (parent.clientHeight - 8) / guide.offsetHeight,
        ),
      );
      guide.style.setProperty('--guide-fit', String(scale));
    };
    const schedule = () => {
      if (disposed) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(node);
    const mutations = new MutationObserver(schedule);
    mutations.observe(node, { childList: true, subtree: true });
    document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);
  return (
    <div className={`stage-focus gallery-focus-${definition.id}`}>
      <div className="gallery-scene-intro">
        <h1>{t(definition.title)}</h1>
        <p>{t(definition.description)}</p>
      </div>
      <div
        ref={scene}
        className={`gallery-scene ${definition.id === 'board' ? 'gallery-board' : ''}`}
      >
        {children}
      </div>
      {composer && <div className="gallery-composer">{composer}</div>}
    </div>
  );
}
