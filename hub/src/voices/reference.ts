import { base64 } from '../encoding';
import zh from './zh.wav';
import en from './en.wav';

export type Reference = { wav: string; pcm: string };
const loaded = new Map<string, Promise<Reference>>();

// Tool duplex takes the WAV file. Ordinary duplex takes 16 kHz mono Float32 PCM.
async function read(url: string): Promise<Reference> {
  const response = await fetch(url);
  if (!response.ok) throw Error('Reference voice HTTP ' + response.status);
  const buffer = await response.arrayBuffer();
  return { wav: base64(buffer), pcm: base64(wavSamples(buffer).buffer as ArrayBuffer) };
}

export function wavSamples(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  for (let at = 12; at + 8 <= buffer.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (view.getUint32(at) === 0x64617461) {
      const start = at + 8;
      const samples = new Float32Array(Math.min(size, buffer.byteLength - start) >> 1);
      for (let i = 0; i < samples.length; i++)
        samples[i] = view.getInt16(start + i * 2, true) / 32768;
      return samples;
    }
    at += 8 + size + (size % 2);
  }
  throw Error('Invalid reference voice');
}

export function loadReference(voice: 'zh' | 'en') {
  let task = loaded.get(voice);
  if (!task) {
    task = read(voice === 'zh' ? zh : en);
    task.catch(() => loaded.delete(voice));
    loaded.set(voice, task);
  }
  return task;
}
