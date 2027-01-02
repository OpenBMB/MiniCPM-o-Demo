import { useLayoutEffect, useRef, useState } from 'react';

import type { OrbState } from './orbMotion';
import { createOrbRenderer } from './orbRenderer';

type Renderer = ReturnType<typeof createOrbRenderer>;
type Surface = 'still' | 'webp' | 'webgl2';

/**
 * 管理丝带的独立时钟和 GPU 生命周期。停靠时只调整分辨率，离屏和隐藏时不推进时钟。
 * @param state 当前通话状态。
 * @returns 画布引用及当前应展示的渲染方式。
 */
export function useOrbCanvas(state: OrbState) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef(state);
  const renderer = useRef<Renderer>(undefined);
  const clock = useRef(0);
  const [surface, setSurface] = useState<Surface>();

  useLayoutEffect(() => {
    current.current = state;
    renderer.current?.change(state, clock.current);
  }, [state]);

  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = true;
    let lost = false;
    let last = 0;
    let frame = 0;

    function tick(now: number) {
      const gpu = renderer.current;
      if (!gpu) return;
      // 对高刷新率设备限制绘制频率，尤其是后台音视频通话期间。
      const elapsed = now - last;
      if (elapsed >= 1000 / 60 - 1) {
        clock.current += Math.min(100, elapsed);
        last = now;
        gpu.draw(clock.current);
      }
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden) return;
      if (renderer.current) {
        last = performance.now();
        renderer.current.draw(clock.current);
        frame = requestAnimationFrame(tick);
      }
    }

    const initialize = () => {
      renderer.current?.dispose();
      renderer.current = undefined;
      clock.current = 0;
      let next: Surface = 'still';
      if (!media.matches) {
        if (!lost) renderer.current = createOrbRenderer(node, current.current);
        renderer.current?.resize(node.clientWidth);
        next = renderer.current ? 'webgl2' : 'webp';
      }
      setSurface(next);
      sync();
    };

    function onLost(event: Event) {
      event.preventDefault();
      lost = true;
      initialize();
    }
    function onRestored() {
      lost = false;
      initialize();
    }

    const resize = new ResizeObserver(([entry]) => {
      renderer.current?.resize(entry.contentRect.width);
      sync();
    });
    const intersection =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            sync();
          })
        : undefined;
    resize.observe(node);
    intersection?.observe(node);
    node.addEventListener('webglcontextlost', onLost);
    node.addEventListener('webglcontextrestored', onRestored);
    media.addEventListener('change', initialize);
    document.addEventListener('visibilitychange', sync);
    initialize();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection?.disconnect();
      node.removeEventListener('webglcontextlost', onLost);
      node.removeEventListener('webglcontextrestored', onRestored);
      media.removeEventListener('change', initialize);
      document.removeEventListener('visibilitychange', sync);
      renderer.current?.dispose();
      renderer.current = undefined;
    };
  }, []);

  return { canvas, surface };
}
