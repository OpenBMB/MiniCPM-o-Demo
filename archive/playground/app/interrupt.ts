// Only the playback side is gated. O5.5 continues receiving every microphone packet.
// The FC stream can deliver a unit's TTS *after* its spoken.end event.
export class InterruptGate {
  private recent = 0;
  private silence = 0;
  private armed = false;
  private until = 0;
  private closedThrough = -1;
  private lastUnit = -1;
  private endUnit = -1;

  /** 40 ms samples. Require a quiet gap and four active windows out of five. */
  sample(active: boolean, now: number, interrupt: () => boolean) {
    this.silence = active ? 0 : this.silence + 1;
    if (this.silence >= 6) this.armed = true;
    this.recent = ((this.recent << 1) | Number(active)) & 31;
    if (!this.armed || !active) return;
    const missing = this.recent ^ 31;
    if ((missing & (missing - 1)) !== 0) return;
    this.armed = false;
    if (!interrupt()) return;
    this.closedThrough = Math.max(this.closedThrough, this.lastUnit);
    // An already-ended utterance can still be playing. Don't suppress the next reply.
    if (this.lastUnit > this.endUnit) this.until = now + 3000;
  }

  end(unit: number, reason: string) {
    if (reason !== "listen" && reason !== "turn_eos") return;
    this.endUnit = Math.max(this.endUnit, unit);
    if (this.until && unit >= this.lastUnit) {
      this.closedThrough = Math.max(this.closedThrough, unit);
      this.until = 0;
    }
  }

  allow(unit: number, now: number) {
    if (!Number.isInteger(unit)) return true;
    this.lastUnit = Math.max(this.lastUnit, unit);
    if (now >= this.until) this.until = 0;
    if (this.until) this.closedThrough = Math.max(this.closedThrough, unit);
    return unit > this.closedThrough;
  }
}
