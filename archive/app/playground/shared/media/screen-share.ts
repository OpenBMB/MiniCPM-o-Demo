import { t } from '../i18n';
import type { SessionSettings } from '../session/types';

// 共享屏幕的画面和声音：整个页面只留一份，预览和对话共用。
// 浏览器每次共享都会弹窗让用户选屏幕 / 窗口 / 标签页，而且只能在用户点击时弹，
// 所以由页面在点击时申请，之后预览、对话都直接拿这一份，直到关掉画面或换回摄像头才停。

export type VideoSource = 'camera' | 'screen';
type ScreenResolutionSettings = Pick<SessionSettings, 'highQualityVideo' | 'moderateQualityVideo'>;
type ScreenVideoConstraints = MediaTrackConstraints & { resizeMode?: 'none' | 'crop-and-scale' };

let stream: MediaStream | null = null;
let shareRequest = 0;
let pendingShare: Promise<MediaStream> | null = null;
let resolutionChange = Promise.resolve();
let appliedResolution = '';
const endedListeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
let audioEnabled = true;
const changed = () => changeListeners.forEach((listener) => listener());

export function subscribeScreenShare(listener: () => void) {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function screenAudioStream() {
  if (!audioEnabled) return null;
  const tracks = screenStream()
    ?.getAudioTracks()
    .filter((track) => track.readyState === 'live');
  return tracks?.length ? new MediaStream(tracks) : null;
}

/** Stable primitive snapshot for React and the audio graph. */
export function screenAudioStatus(): 'off' | 'unavailable' | 'disabled' | 'silent' | 'active' {
  const current = screenStream();
  if (!current) return 'off';
  const tracks = current.getAudioTracks().filter((track) => track.readyState === 'live');
  if (!tracks.length) return 'unavailable';
  if (!audioEnabled) return 'disabled';
  return tracks.every((track) => track.muted) ? 'silent' : 'active';
}

export function setScreenAudioEnabled(enabled: boolean) {
  audioEnabled = enabled;
  changed();
}

/** 手机浏览器基本不能共享屏幕，只在电脑上提供这个选项。 */
export function screenShareSupported() {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getDisplayMedia) &&
    !matchMedia('(pointer: coarse)').matches
  );
}

/** 当前共享中的画面；没有在共享时为空。 */
export function screenStream() {
  return stream?.getVideoTracks().some((track) => track.readyState === 'live') ? stream : null;
}

function screenVideoConstraints(settings?: ScreenResolutionSettings): ScreenVideoConstraints {
  if (settings?.highQualityVideo) return { resizeMode: 'none' };
  if (settings?.moderateQualityVideo) {
    return { width: { max: 1440 }, height: { max: 1080 }, resizeMode: 'crop-and-scale' };
  }
  return {};
}

/** Serialize changes on the same shared track. */
export function updateScreenResolution(settings: ScreenResolutionSettings) {
  const current = screenStream();
  if (!current) return Promise.resolve();
  const constraints = screenVideoConstraints(settings);
  const key = JSON.stringify(constraints);
  resolutionChange = resolutionChange.then(async () => {
    if (screenStream() !== current || appliedResolution === key) return;
    const track = current.getVideoTracks().find((video) => video.readyState === 'live');
    try {
      await track?.applyConstraints(constraints);
      if (screenStream() === current) appliedResolution = key;
    } catch {
      // Keep the actual capture if a browser rejects the request.
    }
  });
  return resolutionChange;
}

export function cancelPendingScreenShare() {
  shareRequest++;
  pendingShare = null;
}

export async function startScreenShare(settings?: ScreenResolutionSettings) {
  const current = screenStream();
  if (current) return current;
  if (pendingShare) return pendingShare;
  const request = ++shareRequest;
  const pending = acquireScreenShare(request, settings);
  pendingShare = pending;
  try {
    return await pending;
  } finally {
    if (pendingShare === pending) pendingShare = null;
  }
}

async function acquireScreenShare(request: number, settings?: ScreenResolutionSettings) {
  if (!screenShareSupported()) throw new Error(t('这个浏览器不支持共享屏幕。'));
  const next = await navigator.mediaDevices.getDisplayMedia({
    video: settings?.highQualityVideo || settings?.moderateQualityVideo
      ? screenVideoConstraints(settings)
      : true,
    // Optional Chromium hints; other browsers may ignore them.
    // excludeOwnAudio reduces feedback when capturing system audio, where supported.
    systemAudio: 'include',
    selfBrowserSurface: 'exclude',
    audio: { suppressLocalAudioPlayback: false, excludeOwnAudio: true },
  } as DisplayMediaStreamOptions);
  if (request !== shareRequest) {
    next.getTracks().forEach((track) => track.stop());
    throw new DOMException('Screen share selection was cancelled', 'AbortError');
  }
  stream = next;
  resolutionChange = Promise.resolve();
  appliedResolution = '';
  audioEnabled = true;
  for (const track of next.getAudioTracks()) {
    for (const event of ['ended', 'mute', 'unmute']) track.addEventListener(event, changed);
  }
  next.addEventListener('addtrack', changed);
  next.addEventListener('removetrack', changed);
  changed();
  for (const track of next.getVideoTracks())
    // 用户在浏览器自带的「停止共享」条上点了停止。
    track.addEventListener('ended', () => {
      if (stream !== next) return;
      stream = null;
      next.getTracks().forEach((track) => track.stop());
      changed();
      endedListeners.forEach((listener) => listener());
    });
  return next;
}

export function stopScreenShare() {
  cancelPendingScreenShare();
  const current = stream;
  stream = null;
  current?.getTracks().forEach((track) => track.stop());
  changed();
}

/** 用户从浏览器那边停止共享时通知（页面自己调 stopScreenShare 不算）。 */
export function onScreenShareEnded(listener: () => void) {
  endedListeners.add(listener);
  return () => {
    endedListeners.delete(listener);
  };
}
