type Point = { x: number; y: number };
type Stroke = { points: Point[]; color: string; size: number };
export const paperColor = '#fffefa';

// The same surface is displayed and captured. No UI or hints in video frames.
export function paper(canvas: HTMLCanvasElement, changed: () => void) {
  // No frame is available until the connected workspace has been laid out.
  canvas.width = canvas.height = 0;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const strokes: Stroke[] = [];
  const redo: Stroke[] = [];
  let pointer: number | undefined;
  function draw(s: Stroke, start = 0) {
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size;
    ctx.beginPath();
    const p = s.points[start];
    ctx.moveTo(p.x, p.y);
    if (s.points.length === 1) ctx.lineTo(p.x + 0.01, p.y);
    for (let i = start + 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
    ctx.stroke();
  }
  function paint() {
    ctx.fillStyle = paperColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    strokes.forEach((s) => draw(s));
  }
  function point(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  }
  function stop(e?: PointerEvent) {
    if (pointer === undefined || (e && e.pointerId !== pointer)) return;
    pointer = undefined;
    paint();
    changed();
  }
  const board = {
    // Keep the previous pixel budget while fitting the first sheet to the workspace.
    // Writing either canvas dimension again would erase the drawing.
    fit(width: number, height: number) {
      if (canvas.width || !width || !height) return;
      const scale = Math.min(Math.sqrt(900_000 / (width * height)), 1920 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.style.setProperty('--paper-ratio', String(canvas.width / canvas.height));
      paint();
    },
    color: '#273456',
    size: 9,
    eraser: false,
    locked: true,
    get dirty() {
      return strokes.some((s) => s.color !== paperColor);
    },
    get undoable() {
      return strokes.length > 0;
    },
    get redoable() {
      return redo.length > 0;
    },
    snapshot() {
      return canvas.toDataURL('image/jpeg', 0.94);
    },
    undo() {
      stop();
      if (strokes.length) redo.push(strokes.pop()!);
      paint();
      changed();
    },
    redo() {
      stop();
      if (redo.length) strokes.push(redo.pop()!);
      paint();
      changed();
    },
    fresh() {
      stop();
      strokes.length = redo.length = 0;
      paint();
      changed();
    },
    dispose() {
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          null;
    },
  };
  canvas.onpointerdown = (e) => {
    if (!canvas.width || board.locked || pointer !== undefined || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    redo.length = 0;
    const stroke = {
      points: [point(e)],
      color: board.eraser ? paperColor : board.color,
      size: board.eraser ? Math.max(38, board.size * 3) : board.size,
    };
    strokes.push(stroke);
    draw(stroke);
  };
  canvas.onpointermove = (e) => {
    if (board.locked || e.pointerId !== pointer) return;
    const stroke = strokes.at(-1)!;
    const start = stroke.points.length - 1;
    const points = e.getCoalescedEvents?.();
    for (const p of points?.length ? points : [e]) stroke.points.push(point(p));
    draw(stroke, start);
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = stop;
  paint();
  return board;
}
export type Paper = ReturnType<typeof paper>;
