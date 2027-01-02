import type { OpusEncoderHandle } from 'libopus-wasm';

const pcm = 'pcm_f32le';
const opus = 'opus';
const rate = 16000;
const frameSamples = 320;
const text = new TextEncoder();

type Input = {
  input_id: string;
  max_slice_nums?: number;
  force_listen?: boolean;
  video_frames?: string[];
};

export class BinaryWsMedia {
  private codec: typeof pcm | typeof opus | null = null;

  private constructor(private encoder?: OpusEncoderHandle) {}

  static async create() {
    try {
      const { createEncoder, Application } = await import('libopus-wasm');
      return new BinaryWsMedia(await createEncoder({
        sampleRate: rate, channels: 1, frameSize: frameSamples,
        application: Application.Voip, bitrate: 32000,
      }));
    } catch {
      return new BinaryWsMedia();
    }
  }

  configure(capability?: { version?: number; audio_codecs?: string[] }) {
    const supported = capability?.version === 1 && Array.isArray(capability.audio_codecs)
      ? capability.audio_codecs : [];
    this.codec = this.encoder && supported.includes(opus) ? opus
      : supported.includes(pcm) ? pcm : null;
  }

  get usesOpus() {
    return this.codec === opus;
  }

  close() {
    this.encoder?.free();
    this.encoder = undefined;
    this.codec = null;
  }

  pack(input: Input, samples?: Float32Array) {
    if (!this.codec || samples?.length !== rate) return null;
    const { input_id, max_slice_nums, force_listen, video_frames } = input;
    if ((video_frames?.length ?? 0) > 1) return null;
    const image = video_frames?.[0] ? atob(video_frames[0]) : '';
    if (image.length > 16 * 1024 * 1024) return null;
    const encoder = this.codec === opus ? this.encoder : undefined;
    const packets: Uint8Array[] = [];
    if (encoder) {
      for (let offset = 0; offset < samples.length; offset += frameSamples)
        packets.push(encoder.encodeFloat(samples.subarray(offset, offset + frameSamples)));
    }

    const header = text.encode(JSON.stringify({ audio_codec: this.codec, input_id, max_slice_nums, force_listen }));
    const audioBytes = encoder ? packets.reduce((size, packet) => size + 2 + packet.length, 0)
      : samples.byteLength;
    const wire = new Uint8Array(16 + header.length + audioBytes + image.length);
    const view = new DataView(wire.buffer);
    wire.set([0x4f, 0x35, 0x4d, 0x31]);
    view.setUint32(4, header.length);
    view.setUint32(8, audioBytes);
    view.setUint32(12, image.length);
    wire.set(header, 16);
    let offset = 16 + header.length;
    if (encoder) {
      for (const packet of packets) {
        view.setUint16(offset, packet.length);
        wire.set(packet, offset + 2);
        offset += 2 + packet.length;
      }
    } else {
      for (const sample of samples) {
        view.setFloat32(offset, sample, true);
        offset += Float32Array.BYTES_PER_ELEMENT;
      }
    }
    for (let i = 0; i < image.length; i++) wire[offset + i] = image.charCodeAt(i);
    return wire;
  }
}
