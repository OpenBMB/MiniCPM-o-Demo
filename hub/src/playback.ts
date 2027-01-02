/** Queue a turn without inserting a new delay between consecutive chunks. */
export class PlaybackQueue {
  end = 0;
  lastGapMs = 0;
  private speaking = false;
  private gaps = 0;
  finish() {
    this.speaking = false;
    this.gaps = 0;
  }
  schedule(now: number, samples: Float32Array, rate: number, delayMs: number) {
    const delay = delayMs / 1000;
    let at = this.end;
    if (!this.speaking) {
      at = Math.max(at, now + delay);
    } else if (at <= now) {
      if (now > at) this.lastGapMs = Math.round((now - at) * 1000);
      const fade = Math.min(samples.length, Math.round(rate * 0.005));
      for (let i = 0; i < fade; i++) samples[i] *= i / fade;
      const extra = delay === 0 ? 0 : Math.min(0.24, 0.08 * this.gaps);
      this.gaps++;
      at = now + Math.max(delay, Math.min(0.4, delay + extra));
    }
    this.speaking = true;
    this.end = at + samples.length / rate;
    return at;
  }
}

export function cue(ctx: AudioContext, output: AudioNode, frequency: number) {
  const gain = ctx.createGain();
  const tone = ctx.createOscillator();
  tone.frequency.value = frequency;
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.04, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
  tone.connect(gain).connect(output);
  tone.start(now);
  tone.stop(now + 0.16);
}
