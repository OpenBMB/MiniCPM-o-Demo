import { numericSetting } from '../session/presets';
import { MAX_SLICE_OPTIONS } from '../session/options';
import type { CaseDefinition, SessionSettings } from '../session/types';
import { Field, Section, Toggle } from './controls';
import { t } from '../i18n';

export function ParameterSettings({
  definition,
  settings: s,
  onSettings: change,
  disabled,
}: {
  definition: CaseDefinition;
  settings: SessionSettings;
  onSettings: (patch: Partial<SessionSettings>) => void;
  disabled: boolean;
}) {
  const number = (
    key: keyof SessionSettings,
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => {
    [min, max, step] = numericSetting(s, key, [min, max, step]);
    return (
      <Field label={label}>
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={s[key] as number}
          disabled={
            disabled &&
            ![
              'playbackDelay',
              'screenSubtitleHeight',
              'screenSubtitleBottom',
              'screenSubtitleTop',
            ].includes(key)
          }
          onChange={(e) => {
            if (e.target.value !== '')
              change({
                [key]: Math.min(max, Math.max(min, Number(e.target.value))),
                ...(key === 'playbackDelay' ? { playbackPreference: true } : {}),
              });
          }}
        />
      </Field>
    );
  };
  return (
    <>
      {definition.protocol === 'ordinary' && (
        <>
          <Section title={t('上下文与滑窗')}>
            <Field label={t('滑窗模式')}>
              <select
                value={s.slidingWindowMode}
                disabled={disabled}
                onChange={(e) =>
                  change({
                    slidingWindowMode: e.target.value as SessionSettings['slidingWindowMode'],
                  })
                }
              >
                {s.allowedSlidingModes.map((mode) => (
                  <option value={mode} key={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </Field>
            {s.slidingWindowMode === 'basic' && (
              <>
                {number('basicHigh', t('启动阈值 · tokens'), 1, 262144)}
                {number('basicLow', t('保留阈值 · tokens'), 1, 262144)}
              </>
            )}
            {s.slidingWindowMode === 'kv_surgery' && (
              <>
                {number('contextMaxUnits', 'Context max units', 1, 320)}
                {number('textSink', 'Text sink', 0, 32768)}
                {number('textWindow', 'Text sliding window', 1, 32768)}
              </>
            )}
          </Section>
          <Section title={t('Listen / Speak 判定')}>
            <Toggle
              label={t('Binary 判定（关闭为 legacy）')}
              checked={s.binaryDecision}
              disabled={disabled}
              onChange={(binaryDecision) => change({ binaryDecision })}
            />
            {number('speakThreshold', 'Speak threshold', 0.01, 0.99, 0.01)}
          </Section>
        </>
      )}
      {definition.video && (
        <Section title={t('屏幕字幕')}>
          {number('screenSubtitleHeight', t('字幕区域高度 · %'), 5, 80)}
          {number('screenSubtitleBottom', t('底部不透明度 · %'), 0, 100)}
          {number('screenSubtitleTop', t('顶部不透明度 · %'), 0, 100)}
        </Section>
      )}
      {definition.video && (
        <Section title={t('视频理解')}>
          <Field label={t('最大切片数')}>
            <select
              disabled={disabled}
              value={s.maxSliceNums}
              onChange={(e) => change({ maxSliceNums: Number(e.target.value) as SessionSettings['maxSliceNums'] })}
            >
              {MAX_SLICE_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
          <Toggle
            label={t('前置摄像头')}
            checked={s.frontCamera}
            disabled={disabled}
            onChange={(frontCamera) => change({ frontCamera })}
          />
          <Toggle
            label={t('镜像输入画面')}
            checked={s.mirror}
            disabled={disabled}
            onChange={(mirror) => change({ mirror })}
          />
        </Section>
      )}
      <Section title={t('播放设置')}>
        {number(
          'playbackDelay',
          t('播放预缓冲 · ms'),
          0,
          definition.protocol === 'fc' ? 3000 : 2000,
          50,
        )}
      </Section>
    </>
  );
}
