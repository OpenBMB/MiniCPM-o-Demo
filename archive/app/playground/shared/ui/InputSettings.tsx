import { numericSetting, settingOptions } from '../session/presets';
import { useEffect, useRef, useState } from 'react';
import { applyFilePlayback, filePlaybackControl, filePlaybackVolume } from '../media/file-playback';
import type { CaseDefinition, SessionSettings } from '../session/types';
import { Field, Section, Toggle } from './controls';
import { t } from '../i18n';
export function InputSettings({
  definition,
  settings: s,
  onSettings: change,
  onSessionSettings,
  disabled,
  onError,
  showVideoToggle = true,
}: {
  definition: CaseDefinition;
  settings: SessionSettings;
  onSettings: (patch: Partial<SessionSettings>) => void;
  onSessionSettings: (patch: Partial<SessionSettings>) => void;
  disabled: boolean;
  onError: (e: unknown) => void;
  showVideoToggle?: boolean;
}) {
  const filePlayer = useRef<HTMLMediaElement | null>(null);
  const fc = definition.protocol === 'fc';
  const wantsVideo = Boolean(definition.video || (fc && s.fcVideo));
  const audioMode = !wantsVideo && s.fileAudioMode === 'mic' ? 'file' : s.fileAudioMode;
  const playbackControl = filePlaybackControl(wantsVideo, audioMode);
  const playbackVolume = filePlaybackVolume(s, wantsVideo);
  useEffect(() => {
    if (disabled) {
      filePlayer.current?.pause();
    }
  }, [disabled]);
  const [filePreview, setFilePreview] = useState('');
  const [fileDuration, setFileDuration] = useState<number | null>(null);
  useEffect(() => {
    setFileDuration(null);
    if (!s.inputFile) {
      setFilePreview('');
      return;
    }
    const url = URL.createObjectURL(s.inputFile);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [s.inputFile]);
  useEffect(() => {
    if (filePlayer.current) applyFilePlayback(filePlayer.current, playbackVolume);
  }, [filePreview, playbackVolume, wantsVideo, s.inputMode]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then((list) => {
          if (active) setDevices(list);
        })
        .catch(() => {});
    refresh();
    navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener('devicechange', refresh);
    };
  }, []);
  const number = (
    key: keyof SessionSettings,
    label: string,
    min: number,
    max: number,
    step = 1,
    live = false,
  ) => {
    [min, max, step] = numericSetting(s, key, [min, max, step]);
    return (
      <Field label={label}>
        <input
          type="number"
          value={s[key] as number}
          min={min}
          max={max}
          step={step}
          disabled={disabled && !live}
          onChange={(e) => {
            if (e.target.value !== '')
              (disabled && live ? onSessionSettings : change)({
                [key]: Math.min(max, Math.max(min, Number(e.target.value))),
              });
          }}
        />
      </Field>
    );
  };
  const range = (
    key: 'fileVolume' | 'monitor' | 'frameOffset' | 'micTrim' | 'fileTrim',
    label: string,
    min: number,
    max: number,
    step: number,
    unit: string,
    { scale = 1, live = false } = {},
  ) => {
    const value = Number((s[key] * scale).toFixed(2));
    return (
      <Field label={label} hint={`${value}${unit}`}>
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled && !live}
          onChange={(e) =>
            (disabled && live ? onSessionSettings : change)({
              [key]: e.target.valueAsNumber / scale,
            })
          }
        />
      </Field>
    );
  };
  const filePlayerProps = {
    ref: (element: HTMLMediaElement | null) => {
      filePlayer.current = element;
    },
    controls: !disabled,
    preload: 'metadata',
    src: filePreview,
    muted: playbackVolume === 0,
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      const { duration } = e.currentTarget;
      setFileDuration(Number.isFinite(duration) ? duration : null);
    },
  };
  return (
    <Section title={t('输入与设备')} open>
      {fc && showVideoToggle && (
        <Toggle
          label={t('Omni · 摄像头画面')}
          checked={s.fcVideo}
          disabled={disabled}
          onChange={(fcVideo) => change({ fcVideo, inputFile: undefined })}
        />
      )}
      <Field label={t('输入来源')}>
        <select
          disabled={disabled}
          value={s.inputMode}
          onChange={(e) => change({ inputMode: e.target.value as SessionSettings['inputMode'] })}
        >
          {settingOptions(s, 'inputMode', ['live', 'file']).map((mode) => (
            <option key={mode} value={mode}>
              {mode === 'live'
                ? `${t('实时麦克风')}${wantsVideo ? t('与摄像头') : ''}`
                : wantsVideo
                  ? t('视频文件')
                  : t('音频文件')}
            </option>
          ))}
        </select>
      </Field>
      {s.inputMode === 'file' && (
        <>
          <Field label={s.inputFile?.name || t('选择文件')}>
            <input
              type="file"
              accept={wantsVideo ? 'video/*' : 'audio/*'}
              disabled={disabled}
              onChange={(e) => change({ inputFile: e.target.files?.[0] })}
            />
          </Field>
          {fileDuration !== null && (
            <p className="field-hint">
              {t('文件时长')} {fileDuration.toFixed(1)} s
            </p>
          )}
          {filePreview &&
            (wantsVideo ? (
              <video {...filePlayerProps} className="message-media" />
            ) : (
              <audio {...filePlayerProps} className="message-audio" />
            ))}
          <Field label={t('音频来源')}>
            <select
              value={audioMode}
              disabled={disabled}
              onChange={(e) =>
                change({ fileAudioMode: e.target.value as SessionSettings['fileAudioMode'] })
              }
            >
              {settingOptions(
                s,
                'fileAudioMode',
                wantsVideo ? ['file', 'mic', 'mixed'] : ['file', 'mixed'],
              ).map((mode) => (
                <option key={mode} value={mode}>
                  {(
                    {
                      file: t('仅文件音频'),
                      mic: t('仅麦克风'),
                      mixed: t('文件 + 麦克风'),
                    } as any
                  )[mode] || mode}
                </option>
              ))}
            </select>
          </Field>
          {number('padBefore', t('前置静音 · s'), 0, 30)}
          {number('padAfter', t('尾部静音 · s'), 0, 30)}
          {playbackControl === 'fileVolume' &&
            range('fileVolume', t('视频原声播放音量'), 0, 100, 5, '%', { scale: 100, live: true })}
          {wantsVideo && range('frameOffset', t('每秒截帧位置'), 0, 1, 0.05, ' s')}
        </>
      )}
      <button
        className="secondary-button full"
        disabled={disabled}
        onClick={() =>
          void (async () => {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            try {
              setDevices(await navigator.mediaDevices.enumerateDevices());
            } finally {
              stream.getTracks().forEach((track) => track.stop());
            }
          })().catch(onError)
        }
      >
        {t('刷新音频设备')}
      </button>
      {(['micDevice', 'speakerDevice'] as const).map((key) => (
        <Field key={key} label={key === 'micDevice' ? t('麦克风') : t('扬声器')}>
          <select
            value={s[key]}
            disabled={disabled && key === 'micDevice'}
            onChange={(e) => change({ [key]: e.target.value })}
          >
            <option value="">{t('系统默认')}</option>
            {devices
              .filter((d) => d.kind === (key === 'micDevice' ? 'audioinput' : 'audiooutput'))
              .map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || t('设备 {n}', { n: i + 1 })}
                </option>
              ))}
          </select>
        </Field>
      ))}
    </Section>
  );
}
