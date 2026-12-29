export const lanes = ["左", "中", "右"] as const;
export type Lane = (typeof lanes)[number];
export const duration = 60000;
export const defense = 495;
export const laneX = (lane: Lane) => 90 + lanes.indexOf(lane) * 180;
const nose = 32;
const entry = -nose - 4; // The nose and outline start entirely above the canvas.
export const exitTime = 560;
type Point = { x: number; y: number };
export type Shot = {
  ms: number;
  target: number;
  enemy: Lane;
  hp: number;
  lane: Lane | null;
  result: "落空" | "命中" | "击落" | "无效";
  age: number;
  from?: Lane;
  position: Point;
};
export class Battle {
  private random: () => number;
  readonly crossing: number;
  hp = 0;
  target = 0;
  arrived = 0;
  player: Lane = "中";
  private dash = { ms: 0, x: laneX(this.player) };
  history: Shot[] = [];
  kills = 0;
  escaped = 0;
  position!: Point;
  departing?: { ms: number; x: number };
  readonly maneuver: boolean;
  changes: { ms: number; target: number; from: Lane; to: Lane }[] = [];
  private origin!: Lane;
  private turn?: { start: number; length: number; to: Lane; boundary: number };

  constructor(crossing = 4500, random = Math.random, maneuver = false) {
    this.maneuver = maneuver;
    if (!Number.isFinite(crossing) || crossing <= 0)
      throw new RangeError("crossing");
    this.random = random;
    this.crossing = crossing;
    this.spawn(0);
  }
  playerX(ms: number) {
    const t = Math.min(1, (ms - this.dash.ms) / 165);
    const end = laneX(this.player);
    return end + (this.dash.x - end) * (1 - t) ** 3;
  }
  get velocity() {
    return (defense - entry) / this.crossing;
  }
  get enemy() {
    return lanes[Math.floor(this.position.x / 180)];
  }
  private spawn(ms: number) {
    this.target++;
    this.arrived = ms;
    this.origin = lanes[Math.floor(this.random() * 3)];
    this.position = { x: laneX(this.origin), y: entry };
    this.hp = this.random() < 0.45 ? 2 : 1;
    if (this.maneuver) {
      const start = ms + this.crossing * (0.2 + 0.3 * this.random());
      const to = lanes.filter((l) => l !== this.origin)[
        Math.floor(this.random() * 2)
      ];
      const distance = Math.abs(laneX(to) - this.position.x);
      const length = Math.min(
        this.crossing * 0.4,
        distance === 180 ? 480 : 760,
      );
      // First lane boundary on the cosine curve. Record one maneuver even
      // when crossing two lanes or advancing over several skipped frames.
      const boundary =
        start + (length * Math.acos(1 - 180 / distance)) / Math.PI;
      this.turn = { start, length, to, boundary };
    }
  }
  advance(ms: number) {
    const now = Math.min(Math.max(ms, 0), duration);
    while (true) {
      const turn = this.turn;
      if (
        turn &&
        now >= turn.boundary &&
        this.changes.at(-1)?.target !== this.target
      )
        this.changes.push({
          ms: turn.boundary,
          target: this.target,
          from: this.origin,
          to: turn.to,
        });
      const pass = this.arrived + this.crossing;
      if (now < pass) break;
      this.escaped++;
      this.departing = { ms: pass, x: laneX(turn?.to ?? this.origin) };
      this.spawn(pass);
    }
    if (this.departing && now - this.departing.ms >= exitTime)
      this.departing = undefined;
    const start = laneX(this.origin);
    let x = start;
    if (this.turn && now > this.turn.start) {
      const t = Math.min(1, (now - this.turn.start) / this.turn.length);
      x += ((laneX(this.turn.to) - start) * (1 - Math.cos(t * Math.PI))) / 2;
    }
    this.position = {
      x,
      y: entry + this.velocity * (now - this.arrived),
    };
  }
  fire(value: unknown, ms: number) {
    if (ms < 0) return;
    this.advance(ms);
    if (ms >= duration) return;
    const lane = lanes.find((l) => l === value) ?? null;
    const shot: Shot = {
      ms,
      target: this.target,
      enemy: this.enemy,
      hp: this.hp,
      lane,
      age: ms - this.arrived,
      position: this.position,
      from:
        this.changes.at(-1)?.target === this.target
          ? this.changes.at(-1)?.from
          : undefined,
      result: "无效",
    };
    if (lane) {
      if (lane !== this.player) this.dash = { ms, x: this.playerX(ms) };
      this.player = lane;
      if (this.position.y + nose <= 0 || lane !== this.enemy)
        shot.result = "落空";
      else if (--this.hp > 0) shot.result = "命中";
      else {
        shot.result = "击落";
        this.kills++;
        this.spawn(ms);
      }
    }
    this.history.push(shot);
    return shot;
  }
}
