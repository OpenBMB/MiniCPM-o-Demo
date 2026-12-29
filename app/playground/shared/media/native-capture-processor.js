// Keep the iOS audio device at its native rate. Conversion to 16 kHz happens
// once per complete second on the main thread, rather than opening a second
// context at a conflicting rate. Allocate one buffer per second, not per quantum.
class NativeCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = options.processorOptions?.chunkSize || sampleRate;
    this.buffer = new Float32Array(this.size);
    this.offset = 0;
    this.active = false;
    this.port.onmessage = ({ data }) => {
      if (data.command === 'start') {
        this.active = true;
        this.offset = 0;
      } else if (data.command === 'stop') {
        this.active = false;
        this.offset = 0;
      }
    };
  }
  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    if (!input?.length) return true;
    for (const output of outputs[0] || []) output.set(input);
    if (!this.active) return true;
    let consumed = 0;
    while (consumed < input.length) {
      const count = Math.min(input.length - consumed, this.size - this.offset);
      this.buffer.set(input.subarray(consumed, consumed + count), this.offset);
      this.offset += count;
      consumed += count;
      if (this.offset === this.size) {
        const audio = this.buffer;
        this.port.postMessage({ type: 'chunk', audio }, [audio.buffer]);
        this.buffer = new Float32Array(this.size);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('native-capture-processor', NativeCaptureProcessor);
