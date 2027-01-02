import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../shared/media/native-capture-processor.js', import.meta.url), 'utf8');
for (const rate of [16000, 44100, 48000]) {
  let Processor;
  const messages = [];
  vm.runInNewContext(source, {
    AudioWorkletProcessor: class {
      constructor() { this.port = { postMessage: (message, transfer) => messages.push(structuredClone(message, { transfer })) }; }
    },
    sampleRate: rate, Float32Array,
    registerProcessor(name, value) { assert.equal(name, 'native-capture-processor'); Processor = value; },
  });
  const processor = new Processor({ processorOptions: { chunkSize: rate } });
  processor.port.onmessage({ data: { command: 'start' } });
  const samples = Float32Array.from({ length: rate * 3 + 41 }, (_, i) => Math.sin(i * .01) * .25);
  let offset = 0, iteration = 0;
  while (offset < samples.length) {
    const length = Math.min([128, 256, 64, 511][iteration++ % 4], samples.length - offset);
    const input = samples.subarray(offset, offset + length), output = new Float32Array(length);
    assert.equal(processor.process([[input]], [[output]]), true);
    assert.deepEqual(output, input, 'Recording output preserves native PCM');
    offset += length;
  }
  assert.equal(messages.length, 3);
  messages.forEach((message, i) => assert.deepEqual(message.audio, samples.slice(i * rate, (i + 1) * rate)));
  assert.equal(processor.offset, 41);
  processor.port.onmessage({ data: { command: 'stop' } });
  processor.process([[new Float32Array(128)]], [[new Float32Array(128)]]);
  assert.equal(messages.length, 3, 'Stopped capture emits no stale partial chunk');
  processor.port.onmessage({ data: { command: 'start' } });
  assert.equal(processor.offset, 0);
  console.log(`Native capture ${rate} Hz: exact contiguous seconds, passthrough and stop/reset passed.`);
}
