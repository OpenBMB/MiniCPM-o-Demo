import type { SessionSettings } from '../session/types';

export function filePlaybackControl(video: boolean, mode: SessionSettings['fileAudioMode']) {
  if (video && mode !== 'mic') return 'fileVolume';
  if (!video && mode === 'mixed') return 'monitor';
}

export function filePlaybackVolume(
  settings: Pick<SessionSettings, 'fileVolume' | 'monitor' | 'fileAudioMode'>,
  video: boolean,
) {
  const control = filePlaybackControl(video, settings.fileAudioMode);
  if (control === 'fileVolume') return settings.fileVolume;
  if (control === 'monitor') return settings.monitor / 100;
  return video ? 0 : 1;
}

export function applyFilePlayback(player: HTMLMediaElement, volume: number) {
  player.volume = volume;
  player.muted = volume === 0;
}
