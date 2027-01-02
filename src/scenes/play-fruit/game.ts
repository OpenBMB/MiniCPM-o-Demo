import { chooseArc, onArc, type Arc } from './motion';

export const varieties = [
  { name: '西瓜', english: 'Watermelon', points: 35 },
  { name: '苹果', english: 'Apple', points: 10 },
  { name: '草莓', english: 'Strawberry', points: 20 },
  { name: '香蕉', english: 'Banana', points: 15 },
  { name: '葡萄', english: 'Grapes', points: 30 },
  { name: '橙子', english: 'Orange', points: 25 },
];
const statuses = {
  over: ['本局已结束', 'Round over'],
  invalid: ['无效命令', 'Invalid command'],
  hit: ['命中', 'Hit'],
  partial: ['部分命中', 'Partial hit'],
  miss: ['未命中', 'Miss'],
  combo: ['连切中', 'Combo'],
} as const;

export const duration = 60000;
export const sliceIntervalMs = 200;
export type Fruit = (typeof varieties)[number] & {
  id: number;
  slot: number;
  born: number;
  expires: number;
  arc: Arc;
};
export type SliceResult = {
  ok: boolean;
  content: string;
  next?: (at: number | null) => SliceResult;
};

/** 每局维护独立的水果和积分。编号随机且不复用，防止旧命令误切。 */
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
  lastStrike?: { fruit: Fruit; ms: number };
  score = 0;
  cuts = 0;
  playerScore = 0;
  playerCuts = 0;
  effects: { ms: number; fruit: Fruit; player: boolean }[] = [];
  constructor(
    readonly en = false,
    private readonly voiceEn = en,
  ) {
    this.refill([], 0);
  }

  private refill(removed: Fruit[], ms: number) {
    this.fruits = this.fruits.filter((f) => !removed.includes(f));
    const pool = varieties.filter((v) => !this.fruits.some((f) => f.name === v.name));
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
        arc: chooseArc(ms, expires, this.fruits),
      });
    }
  }

  advance(ms: number) {
    if (ms >= duration) return;
    while (this.effects.length && ms - this.effects[0].ms >= 3000) this.effects.shift();
    const expired = this.fruits.filter((f) => f.expires <= ms);
    if (expired.length) this.refill(expired, ms);
  }

  private cut(fruit: Fruit, ms: number, player: boolean) {
    if (player) {
      this.playerScore += fruit.points;
      this.playerCuts++;
    } else {
      this.lastStrike = { fruit, ms };
      this.score += fruit.points;
      this.cuts++;
    }
    this.effects.push({ ms, fruit, player });
    this.refill([fruit], ms);
  }

  playerCut(fruit: Fruit, ms: number) {
    if (ms < 0 || ms >= duration) return false;
    this.advance(ms);
    if (!this.fruits.includes(fruit)) return false;
    this.cut(fruit, ms, true);
    return true;
  }

  private visibleAt(ms: number) {
    return this.fruits.filter(
      (fruit) => onArc(fruit.arc, (ms - fruit.born) / (fruit.expires - fruit.born)).y <= 1,
    );
  }

  run(raw: unknown, ms: number): SliceResult {
    this.advance(ms);
    const command = typeof raw === 'string' && raw.length <= 80 ? raw.trim() : '';
    // 回执跟随通话语言，界面语言只决定游戏中的文案。
    const finish = (key: keyof typeof statuses) => ({
      ok: key === 'hit',
      content: statuses[key][this.voiceEn ? 1 : 0],
    });
    this.lastStrike = undefined;
    if (ms >= duration) return finish('over');
    const ids = /^game slice(?: +[1-9]\d{0,3}){1,4}$/.test(command)
      ? command.split(/ +/).slice(2).map(Number)
      : [];
    if (!ids.length || new Set(ids).size !== ids.length) return finish('invalid');

    // 命令到达时锁定水果对象，玩家抢切后补位的水果不继承原命令。
    const visible = this.visibleAt(ms);
    const targets = ids.map((id) => visible.find((f) => f.id === id));
    let hits = 0;
    let index = 0;
    const complete = () => {
      if (hits === ids.length) return finish('hit');
      return finish(hits ? 'partial' : 'miss');
    };
    const step = (at: number | null): SliceResult => {
      if (at === null || at >= duration) return complete();
      this.advance(at);
      const current = this.visibleAt(at);
      const fruit = targets[index++];
      if (fruit && current.includes(fruit)) {
        if (current.length <= 1) return complete();
        this.cut(fruit, at, false);
        hits++;
      }
      if (index === targets.length) return complete();
      // 每次仅安排下一刀，便于取消剩余动作。
      return { ...finish('combo'), next: step };
    };
    return step(ms);
  }
}
