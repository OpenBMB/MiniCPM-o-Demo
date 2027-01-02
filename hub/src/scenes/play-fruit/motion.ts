// 轨迹使用归一化坐标，窗口尺寸变化时保持相对位置。
export type Arc = {
  x: number;
  dx: number;
  peak: number;
  rise: number;
  curve: number;
};

/** 按飞行进度计算位置及速度。 */
export function onArc(arc: Arc, t: number) {
  const vertical = arc.curve * t - arc.rise;
  return {
    x: arc.x + arc.dx * t,
    y: arc.peak + vertical * vertical,
    dx: arc.dx,
    dy: 2 * vertical * arc.curve,
  };
}

function randomArc(): Arc {
  const span = 0.18 + Math.random() * 0.46;
  const left = 0.12 + Math.random() * (0.76 - span);
  const rightward = Math.random() < 0.5;
  // 通过不同的初始深度让同批水果错峰进入画面。
  const bottom = 1.2;
  const startY = bottom + Math.random() * 0.16;
  const peak = 0.19 + Math.random() * 0.34;
  const rise = Math.sqrt(startY - peak);
  return {
    x: rightward ? left : left + span,
    dx: rightward ? span : -span,
    peak,
    rise,
    curve: rise + Math.sqrt(bottom - peak),
  };
}

type Flying = { born: number; expires: number; arc?: Arc };

/** 选择与现有轨迹遮挡较少的抛物线。 */
export function chooseArc(born: number, expires: number, others: Flying[]) {
  // 密集采样以识别短暂的轨迹交叉。
  const intervals = 32;
  const samples = Array.from({ length: intervals + 1 }, (_, i) => {
    const t = i / intervals;
    const time = born + (expires - born) * t;
    const neighbors = others.flatMap((f) =>
      f.arc && time < f.expires ? [onArc(f.arc, (time - f.born) / (f.expires - f.born))] : [],
    );
    return { t, neighbors };
  });
  let best = randomArc();
  let minCost = Infinity;
  for (let n = 0; n < 96; n++) {
    const arc = n === 0 ? best : randomArc();
    let cost = 0;
    for (const { t, neighbors } of samples) {
      const p = onArc(arc, t);
      for (const q of neighbors) {
        const d2 = ((p.x - q.x) / 0.2) ** 2 + ((p.y - q.y) / 0.22) ** 2;
        if (d2 < 1) cost += (1 - d2) ** 2;
        // 对编号互相遮挡的路径加重惩罚。
        if (d2 < 0.25) cost += 4 * (1 - d2 * 4);
      }
      if (cost >= minCost) break;
    }
    if (cost < minCost) {
      best = arc;
      minCost = cost;
      if (cost === 0) break;
    }
  }
  return best;
}
