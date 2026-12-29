import type { SettingsPresetCatalog } from '../settings-presets';
import { sessionHealth } from './sessionHealth';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { SessionSettings, SessionView } from '../session/types';
import type { SessionController } from '../session/controller';
import { InputSettings } from './InputSettings';
import { McpSettings } from './McpSettings';
import { mcpEnabled } from '../session/mcp';
import { supportsVideoSlices, type VideoSize } from '../media/video-slices';
import { useVideoFileSize } from '../media/use-video-file-size';
import {
  MAX_SLICE_OPTIONS,
  PROMPT_FIELDS,
  systemTextSlots,
  fcAllowed,
  promptMode,
  type PromptMode,
} from '../session/options';
import { withVideoSlot } from '../../../shared/core/system-prefixes.js';
import { loadToolSettings, saveToolSettings } from '../../../uicard/web/tool-settings.js';
import { ToolSettings } from '../../uicard/ToolSettings';
import { DesignIcon } from './DesignIcon';
import { Field, IconButton, Section, Toggle } from './controls';
import { t } from '../i18n';
import {
  connectionPatch,
} from '../session/connections';
import { apiTarget } from '../session/urls';
import { DEFAULT_SPEED_PROBE_URL, resolveSpeedProbeUrl } from '../network/probe';

/** 主入口的四种模式，按高级选项里的显示顺序。 */
const PROMPT_MODES: { key: PromptMode; label: () => string }[] = [
  { key: 'tools', label: () => t('工具开 · 无画面') },
  { key: 'toolsVideo', label: () => t('工具开 · 有画面') },
  { key: 'plain', label: () => t('工具关 · 无画面') },
  { key: 'plainVideo', label: () => t('工具关 · 有画面') },
];
const MODES = fcAllowed
  ? PROMPT_MODES
  : PROMPT_MODES.filter(({ key }) => key === 'plain' || key === 'plainVideo');

/** 预设里的前缀段、任务段原文（高级选项里没改时显示它们）。 */
function presetText(json?: string) {
  try {
    const segments = JSON.parse(json || '[]');
    const { prefix, task } = systemTextSlots(segments);
    return { prefix: segments[prefix]?.text ?? '', task: segments[task]?.text ?? '' };
  } catch {
    return { prefix: '', task: '' };
  }
}

/**
 * 高级选项通常点「确认」后生效。摄像头分辨率、播放音量和混音增益立即应用。
 * 系统提示按主入口的四种模式分开存：工具开/关 × 画面开/关，各自一份，互不影响。
 */
export function DeveloperPanel({
  settings,
  onSettings,
  controller,
  view,
  onClose,
  plainPrompts,
  currentMode,
  presetCatalog,
  settingsPresetId,
  onSettingsPresetIdChange,
  onApplySettingsPreset,
  sessionInfo,
  mobile = false,
  captureSize,
  sliceSize,
  capturePending,
  negotiatingSlices = false,
  onChooseVideoSlices,
}: {
  settings: SessionSettings;
  onSettings: (patch: Partial<SessionSettings>) => void;
  controller: SessionController;
  view: SessionView;
  onClose: () => void;
  /** 关工具时两种模式的预设原文（主入口用，读不到时为空）。 */
  plainPrompts?: { plain: string; plainVideo: string };
  /** 页面现在正处在哪种模式；只有主入口有。 */
  currentMode?: PromptMode;
  presetCatalog: SettingsPresetCatalog;
  settingsPresetId: string;
  onSettingsPresetIdChange: (id: string) => void;
  onApplySettingsPreset: () => void;
  /** 「本次会话信息」显示的 ID；回看历史会话时传那段会话自己的，不传就取当前会话的。 */
  sessionInfo?: { sessionId?: string; traceId?: string };
  mobile?: boolean;
  captureSize?: string;
  sliceSize?: VideoSize | null;
  capturePending?: boolean;
  negotiatingSlices?: boolean;
  onChooseVideoSlices?: (value: SessionSettings['maxSliceNums']) => void;
}) {
  const busy = controller.busy;
  const [mcpOpen, setMcpOpen] = useState(false);
  const preset = presetText(settings.systemDefaults);
  // 面板里的改动先存在草稿里，点「确认」才交出去；关掉面板或换模式就作废。
  const [draft, setDraft] = useState<Partial<SessionSettings>>({});
  const [delays, setDelays] = useState<Record<string, number> | null>(null);
  const fallbackMode: PromptMode = promptMode(
    false,
    Boolean(controller.definition.video || settings.fcVideo),
  );
  const pickMode = (key?: PromptMode): PromptMode =>
    key && MODES.some((item) => item.key === key) ? key : fallbackMode;
  const [mode, setMode] = useState<PromptMode>(() => pickMode(currentMode));
  const pick = <K extends keyof SessionSettings>(key: K): SessionSettings[K] =>
    key in draft ? (draft[key] as SessionSettings[K]) : settings[key];
  const edit = (patch: Partial<SessionSettings>) => setDraft((value) => ({ ...value, ...patch }));
  const connection = { ...settings, ...draft };
  const wantsVideo = controller.definition.video || (controller.definition.protocol === 'fc' && pick('fcVideo'));
  const file = wantsVideo && pick('inputMode') === 'file' ? pick('inputFile') : undefined;
  const draftFileSize = useVideoFileSize(file !== settings.inputFile ? file : undefined);
  const fileChanged = file !== settings.inputFile;
  const usingCurrentMode = pick('inputMode') === settings.inputMode;
  const availableSize = !wantsVideo
    ? null
    : file && fileChanged ? draftFileSize : usingCurrentMode ? sliceSize : null;
  const negotiateSlices = pick('inputMode') === 'live' && onChooseVideoSlices;
  const fixedCameraSize = settings.cameraVga && settings.videoSource !== 'screen';
  const fixedSize = !negotiateSlices || settings.lockVideoResolution !== false || fixedCameraSize
    ? availableSize : null;
  const editConnection = (patch: Partial<SessionSettings>) => edit(connectionPatch(connection, patch));
  const speedProbeUrl = pick('speedProbeUrl') ?? DEFAULT_SPEED_PROBE_URL;
  let probeValidationError = '';
  try {
    const candidate = resolveSpeedProbeUrl(speedProbeUrl);
    if (location.protocol === 'https:' && candidate.protocol !== 'wss:')
      probeValidationError = t('HTTPS 页面只能连接 wss:// 测速探针。');
  } catch {
    probeValidationError = t('请填写 wss:// 地址，或以 / 开头的同源 WebSocket 路径。');
  }
  let connectionValidationError = '';
  try { apiTarget(pick('apiBase')); } catch (error) { connectionValidationError = error instanceof Error ? error.message : String(error); }
  const validationError = probeValidationError || connectionValidationError;
  const dirty = Boolean(Object.keys(draft).length) || delays !== null;
  const confirm = () => {
    if (validationError || negotiatingSlices) return;
    if (delays) saveToolSettings(delays);
    if (Object.keys(draft).length) onSettings(draft);
    setDraft({});
    setDelays(null);
  };
  // 四种模式各自要显示的预设原文：开画面的前缀多一句画面说明，关工具的只有一段。
  const presetOf = (key: PromptMode) =>
    key === 'tools'
      ? { prefix: preset.prefix, task: preset.task }
      : key === 'toolsVideo'
        ? { prefix: withVideoSlot(preset.prefix), task: preset.task }
        : { text: key === 'plain' ? plainPrompts?.plain || '' : plainPrompts?.plainVideo || '' };
  const fields = PROMPT_FIELDS[mode];
  const shown = presetOf(mode);
  const promptField = (
    label: string,
    key: keyof SessionSettings,
    fallback: string,
    rows: number,
  ) => (
    <Field label={label}>
      <textarea
        rows={rows}
        disabled={busy}
        placeholder={fallback ? undefined : t('读取中…')}
        value={(pick(key) as string | null) ?? fallback}
        onChange={(e) => edit({ [key]: e.target.value })}
      />
    </Field>
  );
  const changed = Object.values(fields).some((key) => pick(key as keyof SessionSettings) != null);
  return (
    <aside className="developer-panel" aria-label={t('高级选项')}>
      <header className="developer-heading">
        <span>
          <DesignIcon name="settings" size={18} />
          {t('高级选项')}
        </span>
        <IconButton label={t('收起高级选项')} onClick={onClose}>
          <ChevronRight size={17} />
        </IconButton>
      </header>
      {mcpOpen && <McpSettings presetIds={settings.mcpPresetIds ?? []} onClose={() => setMcpOpen(false)} />}
      <div className="developer-scroll">
        <Section title={t('本次会话信息')} open>
          {(() => {
            const info = sessionInfo || { sessionId: view.sessionId, traceId: view.traceId };
            const rows = [
              [t('会话 ID'), info.sessionId],
              ['Trace ID', info.traceId],
            ] as const;
            // 播放 / 回复状态（原来在会话区左上角的黄色提示）：只对正在进行的这段会话有意义，回看历史时不显示。
            const live = !sessionInfo && ['listening', 'speaking'].includes(view.phase);
            const health = live ? sessionHealth(view.metrics) : null;
            return (
              <dl className="session-info">
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value ? <code>{value}</code> : <span>{t('开始对话后显示')}</span>}</dd>
                  </div>
                ))}
                {!sessionInfo && (
                  <div>
                    <dt>{t('播放与回复状态')}</dt>
                    <dd>
                      {health ? (
                        <span className={`session-health session-health-${health.level}`} title={health.detail} role="status">
                          {health.text}
                        </span>
                      ) : live ? (
                        <b className="session-ok">{t('正常')}</b>
                      ) : (
                        <span>{t('开始对话后显示')}</span>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            );
          })()}
        </Section>
        {mcpEnabled && <button type="button" className="secondary-button full" disabled={busy}
          onClick={() => setMcpOpen(true)}>MCP 配置</button>}
        <Section title={t('配置预设')} open>
          <Field label={t('预设')}>
            <select aria-label={t('配置预设')} value={settingsPresetId} disabled={busy}
              onChange={(event) => onSettingsPresetIdChange(event.target.value)}>
              {presetCatalog.presets.map((preset) => <option key={preset.id} value={preset.id}>{t(preset.label)}</option>)}
            </select>
          </Field>
          <button type="button" className="secondary-button full"
            disabled={busy || view.recordingPending || view.configLoading}
            onClick={() => { setDraft({}); setDelays(null); onApplySettingsPreset(); }}>
            {t('应用预设')}
          </button>
        </Section>
        <InputSettings
          definition={controller.definition}
          settings={{ ...settings, ...draft }}
          onSettings={edit}
          onSessionSettings={(patch) => {
            setDraft((current) =>
              Object.fromEntries(Object.entries(current).filter(([key]) => !(key in patch))),
            );
            onSettings(patch);
          }}
          disabled={busy || negotiatingSlices}
          onError={(error) => controller.setError(error)}
          showVideoToggle={!currentMode}
        />
        <p className="field-hint">{t('选择文件后点确认，再开始会话。文件在浏览器本地读取，按实时节奏发送。')}</p>
        <Section
          title={t('视频采集')}
          badge={captureSize && pick('showCaptureResolution') !== false
            ? t('采集分辨率 · {size}', { size: captureSize })
            : undefined}
          open
        >
          <Toggle
            label={t('显示采集分辨率')}
            checked={pick('showCaptureResolution') !== false}
            disabled={busy}
            onChange={(showCaptureResolution) => edit({ showCaptureResolution })}
          />
          <p className="field-hint">
            {t('关闭后隐藏视频预览上显示的实际采集分辨率。')}
          </p>
          <div className="capture-quality-options" role="group" aria-label={t('视频采集分辨率')}>
            <Toggle
              label={t('最高清')}
              checked={settings.highQualityVideo === true}
              disabled={busy || negotiatingSlices}
              onChange={(highQualityVideo) => onSettings({ highQualityVideo, moderateQualityVideo: false, cameraVga: false })}
            />
            <Toggle
              label={t('较高清')}
              checked={settings.moderateQualityVideo === true && !settings.highQualityVideo}
              disabled={busy || negotiatingSlices}
              onChange={(moderateQualityVideo) => onSettings({ moderateQualityVideo, highQualityVideo: false, cameraVga: false })}
            />
            {mobile && (
              <Toggle
                label="640 × 480"
                checked={settings.cameraVga === true}
                disabled={busy || negotiatingSlices || settings.videoSource === 'screen'}
                onChange={(cameraVga) => onSettings({ cameraVga, highQualityVideo: false, moderateQualityVideo: false })}
              />
            )}
          </div>
          <p className="field-hint">
            {t('较高清优先协商桌面摄像头 1440 × 1080、手机摄像头 1080 × 1440，屏幕共享等比缩小到 1440 × 1080 以内。最高清请求摄像头的最高分辨率或共享源的原始分辨率。')}
          </p>
          <Field label={t('发送帧编码')}>
            <select
              value={pick('videoFrameEncoding')}
              disabled={busy}
              onChange={(event) => edit({ videoFrameEncoding: event.target.value === 'png' ? 'png' : 'jpeg' })}
            >
              <option value="jpeg">JPEG</option>
              <option value="png">{t('无损 PNG')}</option>
            </select>
          </Field>
          {pick('videoFrameEncoding') === 'jpeg' && (
            <Field label={t('JPEG 质量')} hint={pick('jpegQuality').toFixed(2)}>
              <input
                aria-label={t('JPEG 质量')}
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={pick('jpegQuality')}
                disabled={busy}
                onChange={(event) => edit({ jpegQuality: event.target.valueAsNumber })}
              />
            </Field>
          )}
          <Toggle
            label={t('本地录制摄像头')}
            checked={pick('recordCameraLocally') === true}
            disabled={busy}
            onChange={(recordCameraLocally) => edit({ recordCameraLocally })}
          />
          <p className="field-hint">
            {t('按摄像头实际采集的分辨率录制，会话结束时自动下载无字幕视频。')}
          </p>
          {view.recordingPending && pick('recordCameraLocally') && (
            <p className="field-hint">{t('正在完成录制…')}</p>
          )}
          {view.cameraRecordingFilename && (
            <a className="secondary-button full" href={view.recordingUrl} download={view.cameraRecordingFilename}>
              {t('下载会话录制')}
            </a>
          )}
        </Section>
        <Section title={t('API')} open>
          <Field label={t('API 地址')}>
            <input
              type="text"
              value={pick('apiBase')}
              placeholder={t('https://host:port/e/端点名')}
              disabled={busy}
              onChange={(e) => editConnection({ apiBase: e.target.value })}
            />
          </Field>
          <p className="field-hint">
            {t('可以填服务地址、端点（…/e/端点名）或完整 API 地址。')}
          </p>
          <Field label={t('API Key')}>
            <input type="password" autoComplete="off" value={pick('apiKey') || ''}
              placeholder={t('保存到当前浏览器设置')} disabled={busy}
              onChange={(e) => editConnection({ apiKey: e.target.value })} />
          </Field>
          <p className="field-hint">{t('Key 只保存在当前浏览器设置中，并绑定到填写时的 API 地址。')}</p>
        </Section>
        <Section title={t('视频理解')} open>
          <Toggle
            label={t('锁定采集分辨率')}
            checked={settings.lockVideoResolution !== false || fixedCameraSize}
            disabled={busy || capturePending || fixedCameraSize}
            onChange={(lockVideoResolution) => onSettings({ lockVideoResolution })}
          />
          <Field label={t('最大切片数')}>
            <select
              value={pick('maxSliceNums')}
              disabled={busy || (capturePending && pick('inputMode') === 'live')}
              onChange={(event) => {
                const value = Number(event.target.value) as SessionSettings['maxSliceNums'];
                if (negotiateSlices && availableSize) {
                  setDraft(({ maxSliceNums: _, ...rest }) => rest);
                  negotiateSlices(value);
                } else {
                  edit({ maxSliceNums: value });
                }
              }}
            >
              {MAX_SLICE_OPTIONS.map((value) => (
                <option key={value} value={value} disabled={Boolean(fixedSize && !supportsVideoSlices(fixedSize, value))}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
          <p className="field-hint">{t('锁定时按当前尺寸限制切片数。解锁后，切换档位会尝试协商采集尺寸。')}</p>
        </Section>
        <Section title={t('调试对话 Unit')} open>
          <Toggle
            label={t('启用调试对话Unit')}
            checked={pick('debugSidePanel') === true}
            onChange={(debugSidePanel) => edit({ debugSidePanel })}
          />
          <p className="field-hint">
            {t('打开后在页面右侧显示「对话 / Unit」面板：对话是整理过的文字记录，Unit 是模型每一秒的原始输出；关闭则隐藏。')}
          </p>
        </Section>
        <Section title={t('播放缓冲')} open>
          <Field label={t('播放预缓冲 · ms')}>
            <input
              type="number"
              min={0}
              max={3000}
              step={50}
              value={pick('playbackDelay')}
              onChange={(e) => {
                if (e.target.value !== '')
                  edit({ playbackDelay: Math.min(3000, Math.max(0, Number(e.target.value))) });
              }}
            />
          </Field>
          <Toggle
            label={t('音频间隔诊断')}
            checked={pick('audioGapDiagnostics') !== false}
            disabled={busy}
            onChange={(audioGapDiagnostics) => edit({ audioGapDiagnostics })}
          />
          <p className="field-hint">
            {t('检测播放缓冲间隔，并在文字之间显示间隔标记。关闭后不记录或显示间隔诊断。')}
          </p>
          <Toggle
            label={t('会话时序看板')}
            checked={pick('sessionCadenceBoard') !== false}
            disabled={busy}
            onChange={(sessionCadenceBoard) => edit({ sessionCadenceBoard })}
          />
          <p className="field-hint">
            {t('在顶栏显示浏览器输入与 Unit 结果的时序。')}
          </p>
          <Field label={t('看板横向间距')}>
            <input
              type="range"
              min={0.03}
              max={0.5}
              step={0.01}
              value={pick('sessionCadenceScale') ?? 1 / 15}
              disabled={busy}
              onChange={(e) => edit({ sessionCadenceScale: Number(e.target.value) })}
            />
            <small>{t('{n}%（越小越紧凑）', { n: Math.round(Number(pick('sessionCadenceScale') ?? 1 / 15) * 100) })}</small>
          </Field>
        </Section>
        {controller.supportsIOSAudioCompatibility && (
          <Section title={t('iPhone 音频')} open>
            <Toggle
              label={t('音频兼容模式')}
              checked={pick('iosAudioCompatibility') !== false}
              disabled={busy}
              onChange={(iosAudioCompatibility) => edit({ iosAudioCompatibility })}
            />
            <p className="field-hint">
              {t(
                '用于改善 iPhone 播放杂音，下一次会话生效。此模式关闭系统回声消除；外放若出现回声或音量降低，可关闭此项或使用耳机。',
              )}
            </p>
          </Section>
        )}
        <Section title={t('系统提示')} open>
          <div className="prompt-modes" role="tablist" aria-label={t('选择模式')}>
            {MODES.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                className={`prompt-mode ${mode === key ? 'on' : ''}`}
                onClick={() => setMode(key)}
              >
                {label()}
                {currentMode === key && <em>{t('当前')}</em>}
              </button>
            ))}
          </div>
          {'prefix' in fields ? (
            <>
              {promptField(t('前缀段'), fields.prefix, (shown as any).prefix || '', 6)}
              {promptField(t('任务段'), fields.task, (shown as any).task || '', 8)}
            </>
          ) : (
            promptField(t('提示词'), fields.text, (shown as any).text || '', 8)
          )}
          <p className="field-hint">
            {'prefix' in fields
              ? t('开着工具时发出去的是：前缀段 + 任务段。')
              : t('关掉工具时发出去的是：这一段，没有任务段和工具。')}
          </p>
          <p className="field-hint">
            {fcAllowed
              ? settings.systemTextActive || !currentMode
                ? t('四种模式各一份，互不影响；改完点下面的确认，下一次会话生效。')
                : t('这四份是主页面各模式用的；当前页面用它自己的系统提示。')
              : t('两种模式各一份，互不影响；改完点下面的确认，下一次会话生效。')}
          </p>
          {changed && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() =>
                edit(
                  Object.fromEntries(
                    Object.values(fields).map((key) => [key, null]),
                  ) as Partial<SessionSettings>,
                )
              }
            >
              {t('恢复预设原文')}
            </button>
          )}
        </Section>
        {fcAllowed && (
          <Section title={t('工具最短返回时间')} open>
            <ToolSettings value={delays || loadToolSettings()} onChange={(next) => setDelays(next)} />
            {!settings.systemTextActive && (
              <p className="field-hint">{t('只对主页面开着工具时的交互卡片生效。')}</p>
            )}
          </Section>
        )}
        <Section title={t('测速探针')} open>
          <Field label={t('测速探针地址')}>
            <input
              type="url"
              value={speedProbeUrl}
              placeholder={DEFAULT_SPEED_PROBE_URL}
              disabled={busy}
              onChange={(e) => edit({ speedProbeUrl: e.target.value })}
            />
          </Field>
          {probeValidationError && (
            <p role="alert" className="error-banner">
              {probeValidationError}
            </p>
          )}
          <p className="field-hint">
            {t(
              '可以填写 /speed-probe 这样的同源路径，或完整的 wss:// 地址。只影响右上角的网络红黄绿状态，不影响会话 API；确认后会立即连接新地址。',
            )}
          </p>
        </Section>
        {controller.networkTrace && (
          <Section title={t('网络诊断')} open>
            <p className="field-hint">
              {t('导出本次普通双工会话的本地收发与播放排程元数据。不会包含音频内容；播放 gap 表示排程空洞，不代表扬声器实测。')}
            </p>
            <button className="secondary-button full" onClick={() => controller.downloadNetworkTrace()}>
              {t('导出网络诊断 JSON')}
            </button>
          </Section>
        )}
      </div>
      <footer className="developer-apply">
        <button
          className="primary-button"
          disabled={!dirty || Boolean(validationError) || negotiatingSlices}
          onClick={confirm}
        >
          {t('确认')}
        </button>
        <button
          className="text-button"
          disabled={!dirty}
          onClick={() => {
            setDraft({});
            setDelays(null);
          }}
        >
          {t('放弃修改')}
        </button>
        <span className="field-hint">{dirty ? t('有未保存的修改') : t('改完要点确认才生效')}</span>
      </footer>
    </aside>
  );
}
