// AudioWorklet. Average each interval of source samples into one 16 kHz sample.
class Microphone extends AudioWorkletProcessor {
  packet = new Float32Array(16000);
  index = 0;
  phase = 0;
  count = 0;
  sum = 0;
  process(inputs) {
    for (const value of inputs[0][0] ?? []) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.packet[this.index++] = this.sum / this.count;
      this.sum = this.count = 0;
      if (this.index === 16000) {
        this.port.postMessage(this.packet.buffer, [this.packet.buffer]);
        this.packet = new Float32Array(16000);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
