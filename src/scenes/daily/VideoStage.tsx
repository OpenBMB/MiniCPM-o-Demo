import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import './videoStage.css';

interface Props {
  children: ReactNode;
  video: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  results: boolean;
  card: ReactNode;
}

// Keep the capture element mounted when it moves between the main view and the thumbnail.
export function VideoStage({ children, video, enabled, results, card }: Props) {
  const pages = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLCanvasElement>(null);
  const previous = useRef({ enabled, results });
  const [retainCard, setRetainCard] = useState(false);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { enabled, results };
    // Keep the existing card mounted through the reverse transition (including map state).
    if (enabled && results) setRetainCard(true);
    const element = pages.current;
    const source = video.current;
    if (
      !enabled ||
      !before.enabled ||
      before.results === results ||
      !source?.videoWidth ||
      !element?.animate ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setRetainCard(enabled && results);
      return;
    }

    // During the slide the live video is already in the thumbnail. Paint the
    // outgoing page from the same stream without starting a second player.
    const canvas = frame.current;
    let callback: number | undefined;
    function release() {
      if (callback !== undefined) source?.cancelVideoFrameCallback(callback);
      if (canvas) canvas.width = 0;
    }
    if (canvas) {
      const scale = Math.min(1, 1280 / Math.max(source.videoWidth, source.videoHeight));
      canvas.width = Math.round(source.videoWidth * scale);
      canvas.height = Math.round(source.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      const draw = () => {
        if (!ctx || source.readyState < 2) return;
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        callback = source.requestVideoFrameCallback?.(draw);
      };
      draw();
    }
    const motion = element.animate(
      [{ transform: results ? 'translateX(100%)' : 'translateX(-100%)' }, { transform: 'none' }],
      { duration: 360, easing: 'cubic-bezier(.32,0,.16,1)' },
    );
    motion.onfinish = () => {
      release();
      if (!results) setRetainCard(false);
    };
    return () => {
      motion.onfinish = null;
      motion.cancel();
      release();
    };
  }, [enabled, results, video]);

  return (
    <div className="area" data-video-pages={enabled || undefined}>
      <div className="stage-pages" ref={pages} data-results={results || undefined}>
        {children}
        {enabled && results && <canvas className="outgoing-video" ref={frame} aria-hidden="true" />}
        {(results || (enabled && retainCard)) && (
          <div className="stage-card" inert={!results}>
            {card}
          </div>
        )}
      </div>
    </div>
  );
}
