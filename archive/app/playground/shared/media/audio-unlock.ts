// 手机浏览器只允许在「用户点按的那一刻」启动网页声音（AudioContext）。
// 开着摄像头（或切换卡片制作、语言）时，新会话是确认对话框之后由页面自动开始的，不在点按里，
// 回复的语音播放器就一直处于暂停状态：文字照常出来，却听不到声音。
//
// 做法：每次点按时预先建好并解锁一个 AudioContext，下一段会话的播放器直接用它（adoptPrimedAudio）；
// 会话进行中被浏览器暂停的声音（来电、切后台、iOS 中断），下一次点按时也顺手恢复。

//
// 非 iOS（Android 等）：整页只建一个播放用的 AudioContext，所有会话共用、结束时不关闭。
// 原因：麦克风开着回声消除时 Android 处于「通话模式」，这期间新建的播放通道会走通话音量（很小）。
// 切换卡片制作 / 音视频时，点按发生在旧会话麦克风还开着的时候，若此时新建播放器，后续语音就会变小。
// 第一次点按时麦克风尚未打开，在那时建好的播放通道走媒体音量，一直复用即可保持正常音量。

let primed: AudioContext | null = null;
const live = new Set<AudioContext>();
const ios =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const keepPlayback = !ios;

const usable = (ctx: AudioContext | null): ctx is AudioContext => Boolean(ctx && ctx.state !== 'closed');

// 麦克风同理：切换会话时关掉再马上重开，Android Chrome 退出又重进通话模式，外放常被切到听筒。
// 所以非 iOS 上整页只打开一次麦克风，会话结束不关，下一段会话直接复用（离开页面时浏览器自动释放）。
let sharedMic: { stream: MediaStream; device: string } | null = null;
const liveStream = (stream: MediaStream) => stream.getAudioTracks().some((track) => track.readyState === 'live');

/** 手机实时对话打开麦克风：非 iOS 上复用整页共用的那一路。 */
export async function openMicrophone(audio: MediaTrackConstraints) {
  const device = JSON.stringify(audio.deviceId ?? '');
  if (keepPlayback && sharedMic && sharedMic.device === device && liveStream(sharedMic.stream)) return sharedMic.stream;
  sharedMic?.stream.getTracks().forEach((track) => track.stop());
  sharedMic = null;
  const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio });
  if (keepPlayback) sharedMic = { stream, device };
  return stream;
}

/** 会话结束时释放麦克风；整页共用的那一路保留不关。 */
export function releaseMicrophone(stream: MediaStream | null | undefined) {
  if (!stream || stream === sharedMic?.stream) return;
  stream.getTracks().forEach((track) => track.stop());
}

/** 共用的播放 AudioContext：会话结束时不要关闭它。 */
export function isSharedAudio(ctx: AudioContext | null | undefined) {
  return keepPlayback && Boolean(ctx) && ctx === primed;
}

/** 在点按事件里调用：建好（或复用）一个已解锁的 AudioContext 备用。 */
export function primeAudio() {
  try {
    if (!usable(primed)) primed = new AudioContext();
    // 播一个 1 帧的静音片段，iOS 才算真正解锁。
    const source = primed.createBufferSource();
    source.buffer = primed.createBuffer(1, 1, primed.sampleRate);
    source.connect(primed.destination);
    source.start(0);
    void primed.resume().catch(() => {});
  } catch {
    /* 不支持 Web Audio 时什么也不做 */
  }
}

/** 取走备用的 AudioContext（交给播放器，之后由播放器负责关闭）；没有时返回 null。 */
export function takePrimedAudio(): AudioContext | null {
  const ctx = usable(primed) ? primed : null;
  if (!keepPlayback) primed = null;
  return ctx;
}

/** 记下会话正在用的播放 AudioContext，点按时如被暂停就恢复。 */
export function trackAudio(ctx: AudioContext | null | undefined) {
  if (!usable(ctx ?? null) || live.has(ctx!)) return;
  live.add(ctx!);
  ctx!.addEventListener('statechange', () => {
    if (ctx!.state === 'closed') live.delete(ctx!);
  });
}

function onTap() {
  primeAudio();
  for (const ctx of live) {
    if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
  }
}

/** 手机版入口调用一次：在每次点按（捕获阶段）时解锁 / 恢复声音。 */
export function installAudioUnlock() {
  for (const type of ['touchend', 'click'] as const) document.addEventListener(type, onTap, { capture: true, passive: true });
}
