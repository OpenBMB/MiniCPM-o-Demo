import { chooseArc, onArc, type Arc } from "./motion.ts";

const varieties = [
  { name: "西瓜", color: "绿", points: 35 },
  { name: "苹果", color: "红", points: 10 },
  { name: "草莓", color: "红", points: 20 },
  { name: "香蕉", color: "黄", points: 15 },
  { name: "葡萄", color: "紫", points: 30 },
  { name: "橙子", color: "橙", points: 25 },
];
export const duration = 60000;
export type Grounding = "point" | "box" | "still";
export type Aim = { x: number; y: number; box?: number[] };
// Parse a tiny game command language. Never evaluate user or model code.
export function parseAim(command: string, mode: Grounding): Aim | undefined {
  // Some tool calls arrive without the surrounding box tags.
  if (mode === "box" && /^\d{1,4}(?:\s+\d{1,4}){3}$/.test(command)) {
    command = "<box>" + command + "</box>";
  }
  const match =
    mode !== "box"
      ? /^pyautogui\.click\(\s*x\s*=\s*(\d{1,4})\s*,\s*y\s*=\s*(\d{1,4})\s*\)$/.exec(
          command,
        )
      : /^<box>\s*(\d{1,4})\s+(\d{1,4})\s+(\d{1,4})\s+(\d{1,4})\s*<\/box>$/.exec(
          command,
        );
  if (!match) return;
  const coords = match.slice(1).map(Number);
  if (coords.some((v) => v > 1000)) return;
  const [x, y, x2, y2] = coords;
  if (mode !== "box") return { x, y };
  if (x >= x2 || y >= y2) return;
  return { x: (x + x2) / 2, y: (y + y2) / 2, box: coords };
}
export type Fruit = (typeof varieties)[number] & {
  id: number;
  slot: number;
  born: number;
  expires: number;
  arc?: Arc;
  still?: boolean;
};
export type RecordEntry = {
  ms: number;
  command: string;
  result: string;
  hit: Fruit[];
  state: string;
  receipt: string;
  aim?: Aim;
};

// Draw without replacement so the next target cannot be inferred by counting.
export class Orchard {
  private ids: number[] = [];
  private offset = 0;
  private drawId() {
    if (!this.ids.length) {
      this.ids = Array.from({ length: 99 }, (_, i) => this.offset + i + 1);
      this.offset += this.ids.length;
    }
    return this.ids.splice(Math.floor(Math.random() * this.ids.length), 1)[0];
  }
  fruits: Fruit[] = [];
  history: RecordEntry[] = [];
  score = 0;
  cuts = 0;
  playerScore = 0;
  playerCuts = 0;
  covered = false;
  effects: { ms: number; fruit: Fruit; player: boolean }[] = [];
  private readonly visual: boolean;
  readonly grounding?: Grounding;
  hitTest?: (aim: Aim) => Fruit | undefined;
  readonly single: boolean;
  constructor(visual = false, grounding?: Grounding, single = false) {
    this.visual = visual;
    this.grounding = visual ? grounding : undefined;
    this.single = visual && !grounding && single;
    this.refill([], 0);
  }

  private refill(removed: Fruit[], ms: number) {
    this.fruits = this.fruits.filter((f) => !removed.includes(f));
    const pool = varieties.filter(
      (v) => !this.fruits.some((f) => f.name === v.name),
    );
    for (let slot = 0; slot < varieties.length; slot++) {
      if (this.fruits.some((f) => f.slot === slot)) continue;
      const [v] = pool.splice(Math.floor(Math.random() * pool.length), 1);
      const id = this.drawId();
      const expires = ms + 5700 + Math.random() * 2300;
      this.fruits.push({
        ...v,
        slot,
        id,
        born: ms,
        expires,
        arc:
          this.visual && !this.grounding
            ? chooseArc(ms, expires, this.fruits)
            : undefined,
        still: this.grounding === "still",
      });
    }
  }

  advance(ms: number) {
    if (ms >= duration) return;
    while (this.effects.length && ms - this.effects[0].ms >= 3000)
      this.effects.shift();
    const expired = this.fruits.filter((f) => f.expires <= ms);
    if (expired.length) this.refill(expired, ms);
  }

  private cut(fruit: Fruit, ms: number, player: boolean) {
    if (player) {
      this.playerScore += fruit.points;
      this.playerCuts++;
    } else {
      this.score += fruit.points;
      this.cuts++;
    }
    this.effects.push({ ms, fruit, player });
    this.refill([fruit], ms);
  }

  playerCut(fruit: Fruit, ms: number) {
    if (!this.visual || ms < 0 || ms >= duration) return false;
    this.advance(ms);
    if (!this.fruits.includes(fruit)) return false;
    this.cut(fruit, ms, true);
    return true;
  }

  state(ms: number) {
    if (ms >= duration) return "游戏结束，总分" + this.score;
    return (
      "剩余" +
      Math.ceil((duration - ms) / 1000) +
      "秒，得分" +
      this.score +
      "。场上 " +
      this.fruits
        .map((f) => f.id + "号" + f.color + "色" + f.name + f.points + "分")
        .join("，")
    );
  }

  run(raw: unknown, ms: number) {
    this.advance(ms);
    const command =
      typeof raw === "string" && raw.length <= 80 ? raw.trim() : "";
    const entry: RecordEntry = {
      ms,
      command,
      result: "",
      hit: [],
      state: "",
      receipt: "",
    };
    this.history.push(entry);
    const finish = (status: string, result = status, ok = false) => {
      entry.state = this.grounding ? "" : this.state(ms);
      entry.result = result;
      entry.receipt = this.visual ? status : result + "。" + entry.state;
      return { ok, entry, content: entry.receipt };
    };
    if (ms >= duration) return finish("本局已结束");
    if (this.grounding) {
      const aim = parseAim(command, this.grounding);
      if (!aim) return finish("无效命令");
      entry.aim = aim;
      const fruit = this.hitTest?.(aim);
      if (!fruit || !this.fruits.includes(fruit))
        return finish("未命中", "落空");
      entry.hit.push(fruit);
      this.cut(fruit, ms, false);
      return finish("命中", "切中" + fruit.name + " +" + fruit.points, true);
    }
    if (!this.visual && command === "game inspect")
      return finish("查看局面", "查看局面", true);
    const ids = /^game slice(?: +[1-9]\d{0,3}){1,6}$/.test(command)
      ? command.split(/ +/).slice(2).map(Number)
      : [];
    if (
      !ids.length ||
      (!this.single && ids.length > 4) ||
      new Set(ids).size !== ids.length ||
      (!this.visual && ids.length !== 1)
    )
      return finish(
        "无效命令",
        this.visual
          ? this.single
            ? "每批需 1 至 6 个不同编号"
            : "每批需 1 至 4 个不同编号"
          : "无效命令，仅支持 game inspect 或 game slice 单个编号",
      );

    // Freeze both visibility and attempts before any replacements. A stale
    // choice uses its attempt; never promote a lower priority ID to fill it.
    const visible = this.fruits.filter(
      (fruit) =>
        !fruit.arc ||
        onArc(fruit.arc, (ms - fruit.born) / (fruit.expires - fruit.born)).y <=
          1,
    );
    const limit = this.single ? (visible.length > 1 ? 1 : 0) : ids.length;
    const targets = ids
      .slice(0, limit)
      .map((id) => visible.find((f) => f.id === id));
    const results: string[] = [];
    for (const [i, fruit] of targets.entries()) {
      if (fruit) {
        entry.hit.push(fruit);
        this.cut(fruit, ms, false);
        results.push("切中" + fruit.name + " +" + fruit.points);
      } else results.push(ids[i] + "号已失效");
    }
    if (targets.length < ids.length)
      results.push(
        "本批尝试 " +
          targets.length +
          " 个，余下 " +
          (ids.length - targets.length) +
          " 个未执行",
      );
    const ok = entry.hit.length === ids.length;
    return finish(
      ok ? "命中" : entry.hit.length ? "部分命中" : "未命中",
      results.join("，"),
      ok,
    );
  }
}
