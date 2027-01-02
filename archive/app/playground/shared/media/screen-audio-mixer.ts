import { screenAudioStream, subscribeScreenShare } from './screen-share';

/** A mono input bus. Only the microphone is owned by the caller; never stop shared tracks. */
export class ScreenAudioMixer {
  readonly output: GainNode;
  private micGain: GainNode;
  private screenGain: GainNode;
  private screenSource: MediaStreamAudioSourceNode | null = null;
  private unsubscribe: () => void;

  constructor(
    private context: AudioContext,
    private microphone: MediaStreamAudioSourceNode,
  ) {
    this.output = context.createGain();
    this.output.channelCount = 1;
    this.output.channelCountMode = 'explicit';
    this.micGain = context.createGain();
    this.screenGain = context.createGain();
    microphone.connect(this.micGain).connect(this.output);
    this.screenGain.connect(this.output);
    this.unsubscribe = subscribeScreenShare(() => this.refresh());
    this.refresh();
  }

  private refresh() {
    this.screenSource?.disconnect();
    this.screenSource = null;
    const stream = screenAudioStream();
    if (stream) {
      this.screenSource = this.context.createMediaStreamSource(stream);
      this.screenSource.connect(this.screenGain);
    }
    // Average the sources to reserve headroom: two full-scale inputs stay within [-1, 1].
    const gain = stream ? 0.5 : 1;
    this.micGain.gain.setTargetAtTime(gain, this.context.currentTime, 0.01);
    this.screenGain.gain.setTargetAtTime(gain, this.context.currentTime, 0.01);
  }

  stop() {
    this.unsubscribe();
    this.microphone.disconnect(this.micGain);
    this.screenSource?.disconnect();
    this.screenSource = null;
    this.micGain.disconnect();
    this.screenGain.disconnect();
    this.output.disconnect();
  }
}
