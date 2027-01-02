import { Battle, duration } from "./battle";
import { draw } from "./art";

export function newBattle(params: URLSearchParams) {
  const speed = params.get("speed");
  return new Battle(
    speed === "fast" ? 2500 : speed === "slow" ? 8500 : 4500,
    Math.random,
    params.get("route") !== "straight",
  );
}

// The canvas, clock and input are shared by manual play and the voice session.
export function createGame(
  canvas: HTMLCanvasElement,
  battle: Battle,
  onFrame: (ms: number) => void,
) {
  canvas.width = 540;
  canvas.height = 640;
  const screen = canvas.getContext("2d")!;
  let startTime: number | undefined;
  let stopped = false;
  let raf = 0;
  let timer = 0;
  const elapsed = () =>
    startTime === undefined
      ? -1
      : Math.min(duration, performance.now() - startTime);
  function cancel() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  }
  function stop() {
    stopped = true;
    cancel();
    document.removeEventListener("visibilitychange", tick);
  }
  function paint() {
    if (stopped) return;
    const ms = elapsed();
    battle.advance(ms);
    draw(screen, battle, Math.max(0, ms));
    if (ms >= duration) stop();
    onFrame(ms);
  }
  function tick() {
    cancel();
    paint();
    if (stopped) return;
    // Background tabs suspend animation frames. Keep the game clock running.
    if (document.hidden) timer = window.setTimeout(tick, 125);
    else raf = requestAnimationFrame(tick);
  }
  return {
    elapsed,
    stop,
    get running() {
      return !stopped && startTime !== undefined;
    },
    ready() {
      if (startTime === undefined) paint();
    },
    start() {
      if (stopped || startTime !== undefined) return false;
      startTime = performance.now();
      document.addEventListener("visibilitychange", tick);
      tick();
      return true;
    },
    fire(lane: unknown) {
      if (!stopped && startTime !== undefined)
        return battle.fire(lane, elapsed());
    },
  };
}
