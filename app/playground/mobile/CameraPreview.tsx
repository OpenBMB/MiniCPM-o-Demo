import { useEffect, useRef, type RefObject } from 'react';

/** Draw the decoded frame directly: iOS's native video layer can apply a stale
 * portrait/landscape scale after replacing srcObject, despite correct CSS bounds.
 * The source video stays attached for capture, recording and camera controls.
 */
export function MobileCameraPreview({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const panel = canvas?.parentElement;
    const context = canvas?.getContext('2d', { alpha: false });
    if (!video || !canvas || !panel || !context) return;
    let stopped = false;
    let callback = 0;
    let lastDraw = -Infinity;
    const clear = () => {
      context.fillStyle = '#111';
      context.fillRect(0, 0, canvas.width, canvas.height);
    };
    const draw = () => {
      const { width, height } = panel.getBoundingClientRect();
      if (!width || !height || document.hidden) return;
      // Size only the display surface, never the captured/sent frame. Bound the
      // work even when the user expands the preview on a high-DPI phone.
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, 1280 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * pixelRatio));
      const h = Math.max(1, Math.round(height * pixelRatio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return;
      // 手机版主入口（铺满的画面、右上角小窗）按设计稿裁切铺满；其余位置完整显示、留黑边。
      const cover = Boolean(panel.closest('.mobile-desk'));
      const scale = (cover ? Math.max : Math.min)(w / video.videoWidth, h / video.videoHeight);
      const frameWidth = video.videoWidth * scale;
      const frameHeight = video.videoHeight * scale;
      clear();
      context.drawImage(video, (w - frameWidth) / 2, (h - frameHeight) / 2, frameWidth, frameHeight);
      canvas.style.transform = video.style.transform;
    };
    const next = () => {
      if (stopped) return;
      // Do not depend on native video compositing callbacks: the source is
      // transparent, and some browsers stop presenting that layer entirely.
      callback = requestAnimationFrame(frame);
    };
    const frame = (now: number) => {
      if (stopped) return;
      if (now - lastDraw >= 1000 / 30 - 1) {
        draw();
        lastDraw = now;
      }
      next();
    };
    const reset = () => { lastDraw = -Infinity; clear(); };
    const events = ['loadedmetadata', 'loadeddata', 'resize', 'playing'] as const;
    for (const event of events) video.addEventListener(event, draw);
    video.addEventListener('emptied', reset);
    const resize = new ResizeObserver(draw);
    resize.observe(panel);
    document.addEventListener('visibilitychange', draw);
    clear();
    draw();
    next();
    return () => {
      stopped = true;
      cancelAnimationFrame(callback);
      resize.disconnect();
      for (const event of events) video.removeEventListener(event, draw);
      video.removeEventListener('emptied', reset);
      document.removeEventListener('visibilitychange', draw);
    };
  }, [videoRef]);
  return <canvas ref={canvasRef} className="mobile-camera-preview" aria-hidden="true" />;
}
