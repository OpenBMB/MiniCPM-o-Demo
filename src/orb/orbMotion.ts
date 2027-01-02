const states = ['idle', 'listening', 'querying', 'speaking'] as const;
export type OrbState = (typeof states)[number];

const period = [6000, 3000, 2400, 3600];
const turn = Math.PI * 2;
const spin = turn / period[2];

// 每个音节的力度、峰值时刻和宽度。与演示稿一致，起音快、衰减慢。
const accents = [
  [0.87, 230, 170],
  [0.48, 610, 110],
  [1, 970, 190],
  [0.72, 1430, 140],
  [0.37, 1680, 100],
  [0.94, 2210, 210],
  [0.51, 2590, 120],
  [0.83, 2980, 170],
];

function amplitude(phase: number) {
  const time = (phase * period[3]) / turn;
  return accents.reduce((sum, [strength, center, width]) => {
    const distance = time - center;
    const dt = distance - period[3] * Math.round(distance / period[3]);
    const normalized = dt / (width * (dt < 0 ? 0.72 : 1.25));
    return sum + strength * Math.exp(-normalized * normalized);
  }, 0);
}

function rotation(state: OrbState, phase: number) {
  if (state !== 'querying') return { angle: 0, speed: 0 };
  return {
    angle: phase + 0.14 * Math.sin(2 * phase),
    speed: spin * (1 + 0.28 * Math.cos(2 * phase)),
  };
}

/**
 * 用同一条丝带表达四种通话状态。时间单位为毫秒，调用方可在页面不可见时暂停时钟。
 * @param initial 挂载时的通话状态。
 * @returns 按时间采样曲面，以及从当前曲面连续切换目标的控制器。
 */
export function createOrbMotion(initial: OrbState) {
  let state = initial;
  let phases = states.map(() => 0);
  let from = states.map((key) => Number(key === initial));
  let start = 0;
  let duration = 0;
  let offset = 0;
  let slope = 0;

  function sample(clock: number) {
    const elapsed = clock - start;
    const current = phases.map((p, i) => (p + (elapsed * turn) / period[i]) % turn);
    const t = duration ? Math.min(1, Math.max(0, elapsed / duration)) : 1;
    const ease = t * t * (3 - 2 * t);
    const weights = from.map((weight, i) => weight * (1 - ease) + Number(states[i] === state) * ease);
    const target = rotation(state, current[2]);
    // 三次 Hermite 插值保留起始角速度，结束时与目标旋转的方向、速度一致。
    const angle = target.angle + offset * (1 - ease) + slope * duration * t * (1 - t) ** 2;
    const speed =
      target.speed +
      (duration ? (offset * 6 * t * (t - 1)) / duration : 0) +
      slope * (1 - t) * (1 - 3 * t);
    return { weights, phases: current, angle, speed, beat: weights[3] ? amplitude(current[3]) : 0 };
  }

  function change(next: OrbState, clock: number) {
    if (state === next) return;
    const pose = sample(clock);
    from = pose.weights;
    phases = pose.phases;
    const index = states.indexOf(next);
    if (!from[index]) phases[index] = 0;
    const target = rotation(next, phases[2]);
    const distance = pose.angle - target.angle;
    offset = distance - turn * Math.round(distance / turn);
    slope = pose.speed - target.speed;
    // 接近半圈时优先顺着惯性收束，防止突然反转。
    if (next !== 'querying' && offset > Math.PI - 0.45 && slope > 0) offset -= turn;
    duration = next === 'listening' ? 420 : 490;
    if (from[2] > 0 || next === 'querying') duration = 620 + Math.abs(offset) * 96;
    start = clock;
    state = next;
  }

  return { sample, change };
}
