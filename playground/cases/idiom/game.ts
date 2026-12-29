// Kept in the browser. Neither the deck nor the target is part of the session.
export const deck = `
画蛇添足 画龙点睛 守株待兔 掩耳盗铃 亡羊补牢 刻舟求剑 狐假虎威 对牛弹琴
盲人摸象 杯弓蛇影 井底之蛙 水中捞月 拔苗助长 叶公好龙 自相矛盾 滥竽充数
望梅止渴 愚公移山 坐井观天 破釜沉舟 闻鸡起舞 指鹿为马 草木皆兵 四面楚歌
一箭双雕 鸡飞狗跳 鸡犬不宁 鸦雀无声 鱼目混珠 如鱼得水 龙飞凤舞 虎头蛇尾
马到成功 走马观花 鹤立鸡群 狗急跳墙 狼吞虎咽 抱头鼠窜 笨鸟先飞 惊弓之鸟
手舞足蹈 东张西望 抓耳挠腮 挤眉弄眼 目瞪口呆 张牙舞爪 眉开眼笑 捧腹大笑
掩人耳目 交头接耳 垂头丧气 手忙脚乱 目不转睛 眉飞色舞 左顾右盼 昂首挺胸
七上八下 三心二意 千钧一发 一目十行 一心一意 一模一样 十全十美 九牛一毛
大海捞针 雪中送炭 火上浇油 冰天雪地 雨后春笋 风吹草动 水落石出 乘风破浪
画饼充饥 纸上谈兵 火烧眉毛 胸有成竹 半途而废 班门弄斧 南辕北辙 愚不可及
`
  .trim()
  .split(/\s+/);

export function draw(previous?: string) {
  const choices = deck.filter((word) => word !== previous);
  return choices[Math.floor(Math.random() * choices.length)];
}

export type Attempt = { word: string; clue: string };
export class Round {
  number: number;
  target: string;
  board = "____";
  history: Attempt[] = [];
  done = false;
  spoken = "";
  private utterance = "";
  private undoState?: { board: string; done: boolean };

  constructor(number = 1, target = draw()) {
    this.number = number;
    this.target = target;
  }
  get current() {
    return this.history.at(-1);
  }
  // Keep the model's spoken text separate from its structured guess. Never
  // combine different utterances, fill missing characters or reveal a match.
  hear(text: string) {
    if (this.spoken || this.done) return false;
    this.utterance += text;
    const index = this.utterance.indexOf(this.target);
    if (index < 0) {
      this.utterance = this.utterance.slice(-3);
      return false;
    }
    this.spoken = this.utterance.slice(index, index + 4);
    return true;
  }
  endUtterance() {
    this.utterance = "";
  }
  get canUndo() {
    return !!this.undoState;
  }
  get publicState() {
    return { round: this.number, board: this.board, done: this.done };
  }
  get matches() {
    return [...this.target].flatMap((char, i) =>
      this.current?.word[i] === char && this.board[i] === "_" ? [i + 1] : [],
    );
  }
  guess(word: unknown, clue: unknown, confirmed: unknown = "") {
    if (
      this.done ||
      typeof word !== "string" ||
      !/^[\u3400-\u9fff_]{4}$/.test(word) ||
      word === "____" ||
      typeof clue !== "string" ||
      !clue.trim() ||
      clue.length > 60
    )
      return "需要四位猜测（未知用_）和简短线索。";
    // A single utterance can acknowledge the last attempt and add a new clue.
    // Apply feedback before changing the current attempt, never to the new word.
    if (confirmed !== "") {
      if (
        typeof confirmed !== "string" ||
        [...confirmed].some(
          (pos) =>
            this.current?.word[Number(pos) - 1] !== word[Number(pos) - 1],
        )
      )
        return "新猜测应保留玩家刚确认的字。";
      const error = this.confirm(this.current?.word, confirmed);
      if (error || this.done) return error;
    }
    if ([...this.board].some((c, i) => c !== "_" && word[i] !== c))
      return "请保留已确认的字。";
    this.history.push({ word, clue: clue.trim() });
  }
  confirm(word: unknown, positions: unknown) {
    const spoken =
      !!this.spoken && word === this.spoken && positions === "1234";
    if (this.done || (!spoken && (!this.current || word !== this.current.word)))
      return "请确认最近一次登记的猜测。";
    if (
      typeof positions !== "string" ||
      !/^[1-4]{1,4}$/.test(positions) ||
      new Set(positions).size !== positions.length
    )
      return "请用不重复的位置数字。";
    const next = [...this.board];
    for (const pos of positions) {
      const i = Number(pos) - 1;
      if (typeof word !== "string" || word[i] !== this.target[i])
        return "确认与题面不符，请玩家点按确认。";
      next[i] = word[i];
    }
    const board = next.join("");
    const done =
      board === this.target && word === this.target && positions.length === 4;
    if (board === this.board && !done) return "没有新确认的位置。";
    this.undoState = { board: this.board, done: this.done };
    this.board = board;
    this.done = done;
  }
  undo() {
    if (!this.undoState) return;
    this.board = this.undoState.board;
    this.done = this.undoState.done;
    this.undoState = undefined;
  }
}
