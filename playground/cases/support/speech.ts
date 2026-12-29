export const expressions = [
  "得意",
  "心虚",
  "微笑",
  "疑惑",
  "震惊",
  "无语",
  "憋笑",
  "强撑",
] as const;
export type Face = (typeof expressions)[number] | "破防" | "下班";
export const reactions = ["激动反问", "崩溃吐槽", "气急发火"];

// The FC stream can start a tool call in parallel with the first spoken
// syllable. Associate the request with that turn and wait for its audio.
export type Turn = {
  text: string;
  index: number;
  lastUnit: number;
  firstUnit: number;
  ended: number;
  used: boolean;
  retried?: boolean;
  previousSpoken?: string;
};

export class Speech {
  private turn?: Turn;
  private requests = new Map<string, { turn?: Turn; unit: number }>();
  private audio = new Map<number, number>();

  append(unit: number, text: string) {
    if (!this.turn || this.turn.ended)
      this.turn = {
        // A settlement may quote the offer the caller just accepted.
        // Keep only the preceding audible reply, not a history of turns.
        previousSpoken:
          this.turn && !this.turn.used && this.audioTail(this.turn)
            ? this.turn.text
            : undefined,
        index: (this.turn?.index ?? 0) + 1,
        lastUnit: unit,
        text: "",
        firstUnit: unit,
        ended: 0,
        used: false,
      };
    this.turn.lastUnit = unit;
    this.turn.text += text;
  }

  heard(unit: number, until: number) {
    this.audio.set(unit, until);
    for (const key of this.audio.keys())
      if (key < unit - 60) this.audio.delete(key);
  }

  end(unit: number) {
    if (this.turn) {
      this.turn.ended = performance.now();
      this.turn.lastUnit = unit;
    }
  }

  begin(id: string, unit: number) {
    if (!this.requests.has(id))
      this.requests.set(id, { turn: this.turn, unit });
  }

  take(id: string, unit: number) {
    const request = this.requests.get(id) ?? { turn: this.turn, unit };
    this.requests.delete(id);
    return request;
  }

  eligible(turn?: Turn) {
    return turn &&
      turn.index > 1 &&
      !turn.used &&
      (!turn.ended || performance.now() - turn.ended <= 5000)
      ? turn
      : undefined;
  }

  // A resolution can start in a silent unit immediately before speech.
  // Keep in-flight and trailing calls on their original utterance. For a
  // leading call only consider the adjacent reply, never scan the transcript.
  async resolution(
    request: { turn?: Turn; unit: number },
    doneUnit: number,
    matches: (t: Turn) => boolean,
    signal: AbortSignal,
  ) {
    const { turn: prior, unit } = request;
    if (!prior) return;
    const original = this.eligible(prior);
    if (
      !prior.ended ||
      unit <= prior.lastUnit ||
      (original && matches(original))
    )
      return original;
    const limit = performance.now() + 2300;
    while (this.turn === prior && !signal.aborted && performance.now() < limit)
      await new Promise((resolve) => setTimeout(resolve, 40));
    const next = this.turn;
    if (signal.aborted || !next) return;
    if (next === prior) return this.eligible(prior);
    if (
      next.index !== prior.index + 1 ||
      next.firstUnit < unit ||
      next.firstUnit > doneUnit + 2
    )
      return;
    return this.eligible(next);
  }

  private audioTail(turn: Turn) {
    let tail = 0;
    for (const [unit, until] of this.audio) {
      if (unit >= turn.firstUnit && unit <= turn.lastUnit)
        tail = Math.max(tail, until);
    }
    return tail;
  }

  async played(turn: Turn, signal: AbortSignal) {
    const limit = performance.now() + 16000;
    while (!signal.aborted && performance.now() < limit) {
      if (turn.ended) {
        // TTS can coalesce adjacent units, including speech whose initial
        // unit had text only. Wait for the actual scheduled tail of this turn.
        const tail = this.audioTail(turn);
        const now = performance.now();
        const grace = this.audio.has(turn.lastUnit) ? 480 : 1400;
        if (tail && now >= Math.max(turn.ended + grace, tail + 120))
          return true;
        if (!tail && now - turn.ended > 2500) return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return false;
  }
}
