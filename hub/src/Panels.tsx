import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Scan,
  ArrowUp,
  AudioLines,
  Captions,
  ChevronRight,
  MessageSquareText,
  Mic,
  RefreshCw,
  Settings2,
  Terminal,
  Volume2,
  X,
} from 'lucide-react';
import { qualities, type Preferences } from './preferences';
import type { Phase, CustomPrompt, LogKind, Source } from './call';
import { UnitView } from './UnitView';
import type { Unit } from './units';
import './panels.css';

function Drawer({ children, title, close }: { children: ReactNode; title: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="side-sheet"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sheet-inner">{children}</div>
    </dialog>
  );
}
function Heading({ title, en, close }: { title: string; en: boolean; close: () => void }) {
  return (
    <header className="panel-heading">
      <h2>{title}</h2>
      <button aria-label={en ? 'Close' : '关闭'} onClick={close}>
        <X />
      </button>
    </header>
  );
}
type SettingsProps = {
  en: boolean;
  close: () => void;
  locked: boolean;
  phase: Phase;
  elapsed: number;
  metrics?: { sessionId: string; lag: number; gap: number };
  cameraBusy: boolean;
  visual: boolean;
  input: Source;
  audioFile: boolean;
  starting: boolean;
  slicesLocked: boolean;
  editVideo: boolean;
  editMode?: string;
  edit: (mode: string) => void;
  mode: string;
  prefs: Preferences;
  patch: (part: Partial<Preferences>) => void;
  prefix: string;
  task: string;
  custom: CustomPrompt;
  change: (next: CustomPrompt) => void;
  reset: () => void;
  source?: ReactNode;
};

export function Settings({
  en,
  close,
  locked,
  phase,
  elapsed,
  metrics,
  cameraBusy,
  visual,
  input,
  audioFile,
  starting,
  slicesLocked,
  editVideo,
  editMode,
  edit,
  mode,
  prefs: p,
  patch,
  prefix,
  task,
  custom,
  change,
  reset,
  source,
}: SettingsProps) {
  const [page, open] = useState<'settings' | 'mode' | 'metrics'>('settings');
  const [copied, setCopied] = useState('');
  const metricsTitle = en ? 'Call metrics' : '通话指标';
  const { sessionId = '', lag = 0, gap = 0 } = metrics ?? {};
  const phaseLabels = en
    ? { live: 'In call', ended: 'Ended', connecting: 'Connecting', idle: sessionId ? 'Ended' : 'Ready' }
    : { live: '通话中', ended: '已结束', connecting: '连接中', idle: sessionId ? '已结束' : '待机' };
  const connection =
    lag >= 2
      ? en
        ? `Behind by ${lag} units`
        : `落后 ${lag} 个单元`
      : gap > 10
        ? en
          ? `Playback gap of ${gap} ms`
          : `播放中断 ${gap} 毫秒`
        : en
          ? 'Healthy'
          : '正常';
  const next = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const advancedTitle = en ? 'Call mode options' : '通话模式选项';
  useEffect(() => {
    if (page !== 'settings') back.current?.focus();
    else next.current?.focus({ preventScroll: true });
  }, [page]);
  const [devices, list] = useState<MediaDeviceInfo[]>([]);
  const [warning, warn] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const title = en ? 'Call settings' : '通话设置';
  async function refresh(ask = false) {
    try {
      warn('');
      if (ask && !locked) {
        setRefreshing(true);
        const media = await navigator.mediaDevices.getUserMedia({ audio: true });
        media.getTracks().forEach((t) => t.stop());
      }
      list(await navigator.mediaDevices.enumerateDevices());
    } catch {
      warn(en ? 'Allow microphone access to list devices.' : '请允许浏览器访问麦克风以读取设备列表。');
    } finally {
      setRefreshing(false);
    }
  }
  useEffect(() => {
    const update = () => void refresh();
    update();
    navigator.mediaDevices?.addEventListener('devicechange', update);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', update);
  }, []);
  function device(kind: 'mic' | 'speaker', name: string) {
    const items = devices.filter(
      (d) =>
        d.kind === (kind === 'mic' ? 'audioinput' : 'audiooutput') &&
        d.deviceId &&
        d.deviceId !== 'default',
    );
    const unsupported = kind === 'speaker' && !('setSinkId' in AudioContext.prototype);
    return (
      <label className="setting-field">
        <span>
          {kind === 'mic' ? <Mic /> : <Volume2 />}
          {name}
        </span>
        <select
          value={p[kind]}
          disabled={(locked && kind === 'mic') || unsupported}
          onChange={(e) => patch({ [kind]: e.target.value })}
        >
          <option value="">{en ? 'System default' : '系统默认'}</option>
          {p[kind] && !items.some((d) => d.deviceId === p[kind]) && (
            <option value={p[kind]}>{en ? 'Refresh to check device' : '请刷新设备列表'}</option>
          )}
          {items.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || name + ' ' + (i + 1)}
            </option>
          ))}
        </select>
        {unsupported && (
          <small>{en ? 'Your browser uses the system output.' : '当前浏览器只支持系统默认输出。'}</small>
        )}
      </label>
    );
  }
  function toggle(
    key: 'captions' | 'developer' | 'buffer' | 'adaptive' | 'earcons',
    title: string,
    icon: ReactNode,
  ) {
    return (
      <button
        type="button"
        className="setting-toggle"
        role="switch"
        aria-checked={p[key]}
        disabled={key === 'adaptive' && (starting || slicesLocked || cameraBusy)}
        onClick={() => patch({ [key]: !p[key] })}
      >
        {icon}
        {title}
        <i />
      </button>
    );
  }
  function fileSetting(
    key: 'padBefore' | 'padAfter' | 'fileVolume' | 'frameOffset',
    label: string,
    max: number,
    step: number,
  ) {
    return (
      <label className="setting-field">
        {label}
        <input
          type="number"
          min={0}
          max={max}
          step={step}
          value={p[key]}
          disabled={locked}
          onChange={(e) => patch({ [key]: Math.max(0, Math.min(max, +e.target.value)) })}
        />
      </label>
    );
  }
  function resolution(key: 'cameraWidth' | 'screenWidth', label: string) {
    return (
      <label className="setting-field">
        {label}
        <select
          value={p[key]}
          disabled={
            starting ||
            cameraBusy ||
            input === 'file' ||
            (key === 'screenWidth' && input === 'screen' && slicesLocked)
          }
          onChange={(e) => patch({ [key]: Number(e.target.value) })}
        >
          {qualities.map((q) => (
            <option key={q.width} value={q.width}>
              {q.width} × {q.height}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <Drawer title={title} close={close}>
      {page !== 'settings' ? (
        <header className="panel-heading">
          <button
            ref={back}
            aria-label={en ? 'Back to settings' : '返回通话设置'}
            onClick={() => open('settings')}
          >
            <ArrowLeft />
          </button>
          <h2>{page === 'mode' ? advancedTitle : metricsTitle}</h2>
          <button aria-label={en ? 'Close' : '关闭'} onClick={close}>
            <X />
          </button>
        </header>
      ) : (
        <Heading {...{ title, en, close }} />
      )}
      <div className="settings-list" hidden={page !== 'settings'}>
        {locked && (
          <small>{en ? 'End the call to edit locked options.' : '挂断后可修改锁定的选项。'}</small>
        )}
        {device('mic', en ? 'Microphone' : '麦克风')}
        {device('speaker', en ? 'Speaker' : '扬声器')}
        <button className="refresh-devices" disabled={refreshing} onClick={() => void refresh(true)}>
          <RefreshCw />
          {en ? 'Refresh audio devices' : '刷新音频设备'}
        </button>
        {warning && <small role="alert">{warning}</small>}
        {!locked && !warning && (
          <small className="device-notice">
            {en
              ? 'Refreshing briefly accesses your microphone to identify devices.'
              : '刷新时会短暂使用麦克风，以读取设备名称。'}
          </small>
        )}
        {visual && toggle('earcons', en ? 'Subtle status earcons' : '状态轻提示音', <Bell />)}
        {source}
        {input === 'file' && (
          <>
            <label className="setting-field">
              {en ? 'File audio' : '文件音频'}
              <select
                value={p.fileAudio}
                disabled={locked}
                onChange={(e) => patch({ fileAudio: e.target.value as Preferences['fileAudio'] })}
              >
                <option value="file">{en ? 'File only' : '仅文件声音'}</option>
                {!audioFile && <option value="mic">{en ? 'Microphone only' : '仅麦克风'}</option>}
                <option value="mixed">{en ? 'File and microphone' : '文件与麦克风混音'}</option>
              </select>
            </label>
            <div className="resolutions">
              {fileSetting('padBefore', en ? 'Leading silence (s)' : '前置静音（秒）', 30, 0.5)}
              {fileSetting('padAfter', en ? 'Trailing silence (s)' : '后置静音（秒）', 30, 0.5)}
              {!audioFile &&
                p.fileAudio === 'file' &&
                fileSetting('fileVolume', en ? 'Playback volume (%)' : '播放音量（%）', 100, 5)}
              {!audioFile &&
                fileSetting('frameOffset', en ? 'Frame offset (s)' : '取帧偏移（秒）', 1, 0.05)}
            </div>
          </>
        )}
        {toggle('captions', en ? 'Captions' : '字幕', <Captions />)}
        {toggle('developer', en ? 'Developer options' : '开发者选项', <Terminal />)}
        {p.developer && (
          <>
            {toggle('buffer', en ? 'Playback buffer' : '播放缓冲', <AudioLines />)}
            <small>
              {en
                ? 'Buffering smooths out network delays. A longer buffer delays the start of each reply.'
                : '缓冲可以减少网络波动造成的卡顿。时长越大，每次回复开始播放得越晚。'}
            </small>
            {p.buffer && (
              <label className="setting-field">
                {en ? 'Buffer delay' : '缓冲时长'} · {p.delay} ms
                <input
                  type="range"
                  min="50"
                  max="3000"
                  step="50"
                  value={p.delay}
                  onChange={(e) => patch({ delay: +e.target.value })}
                />
              </label>
            )}
            {visual && (
              <button className="mode-settings" ref={next} onClick={() => open('mode')}>
                <Settings2 />
                {advancedTitle}
                <ChevronRight />
              </button>
            )}
            {visual && (
              <button className="metrics-settings" onClick={() => open('metrics')}>
                <Activity />
                {metricsTitle}
                <ChevronRight />
              </button>
            )}
          </>
        )}
        <button className="reset-settings" disabled={locked || cameraBusy} onClick={reset}>
          {en ? 'Restore defaults' : '恢复默认设置'}
        </button>
      </div>
      {page === 'metrics' && (
        <div className="settings-list">
          <dl className="call-metrics">
            <div>
              <dt>{en ? 'Status' : '状态'}</dt>
              <dd>{phaseLabels[phase]}</dd>
            </div>
            {phase === 'live' && (
              <>
                <div>
                  <dt>{en ? 'Duration' : '通话时长'}</dt>
                  <dd>
                    {[Math.floor(elapsed / 60), elapsed % 60]
                      .map((n) => String(n).padStart(2, '0'))
                      .join(':')}
                  </dd>
                </div>
                <div>
                  <dt>{en ? 'Connection' : '连接状态'}</dt>
                  <dd>{connection}</dd>
                </div>
              </>
            )}
            {sessionId && (
              <div>
                <dt>{en ? 'Session ID' : '会话 ID'}</dt>
                <dd>{sessionId}</dd>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(sessionId);
                      setCopied(en ? 'Copied' : '已复制');
                    } catch {
                      setCopied(en ? 'Copy failed' : '复制失败');
                    }
                  }}
                >
                  {en ? 'Copy' : '复制'}
                </button>
              </div>
            )}
          </dl>
          {!sessionId && phase === 'idle' && (
            <small>{en ? 'Metrics appear after a call starts.' : '开始通话后显示指标。'}</small>
          )}
          <small role="status">{copied}</small>
        </div>
      )}
      {page === 'mode' && (
        <div className="settings-list">
          {editMode && (
            <label className="setting-field">
              {en ? 'Call mode' : '通话模式'}
              <select value={editMode} onChange={(e) => edit(e.target.value)}>
                <option value="plain">{en ? 'No tools or video' : '不开启工具或视频'}</option>
                <option value="plainVideo">{en ? 'Video only' : '仅开启视频'}</option>
                <option value="tools">{en ? 'Tools only' : '仅开启工具'}</option>
                <option value="toolsVideo">{en ? 'Tools and video' : '开启工具和视频'}</option>
              </select>
            </label>
          )}
          <div className="current-mode">{mode}</div>
          {editMode &&
            (editMode.startsWith('tools') ? (['prefix', 'task'] as const) : (['prefix'] as const)).map(
              (field) => {
                const template = field === 'prefix' ? prefix : task;
                const value = custom[field];
                const title =
                  field === 'task'
                    ? en
                      ? 'Task instructions'
                      : '任务提示词'
                    : editMode.startsWith('tools')
                      ? en
                        ? 'System prompt prefix'
                        : '系统提示前缀'
                      : en
                        ? 'System prompt'
                        : '系统提示词';
                function save(text?: string) {
                  change({ ...custom, [field]: text === template ? undefined : text });
                }
                return (
                  <div className="setting-field" key={editMode + field}>
                    <div className="prompt-title">
                      <label htmlFor={'prompt-' + field}>{title}</label>
                      <button disabled={locked || value === undefined} onClick={() => save()}>
                        {en ? 'Reset' : '恢复默认'}
                      </button>
                    </div>
                    <textarea
                      id={'prompt-' + field}
                      rows={field === 'task' ? 12 : editMode.startsWith('tools') ? 5 : 3}
                      maxLength={8192}
                      disabled={locked}
                      value={value ?? template}
                      onChange={(e) => save(e.target.value)}
                      onBlur={() => {
                        if (value !== undefined && !value.trim()) save();
                      }}
                    />
                  </div>
                );
              },
            )}
          {visual && editVideo && (
            <>
              <h3>{en ? 'Video capture' : '视频采集'}</h3>
              <div className="resolutions">
                {resolution('cameraWidth', en ? 'Camera resolution' : '摄像头分辨率')}
                {resolution('screenWidth', en ? 'Screen share resolution' : '屏幕共享分辨率')}
              </div>
              {input === 'file' && (
                <small>
                  {en
                    ? 'Files use their original resolution. Switch to live capture to change it.'
                    : '文件输入使用原始画面，切回实时采集后可调整分辨率。'}
                </small>
              )}
              {input === 'screen' && (
                <small>
                  {en
                    ? 'Choose a capture limit before sharing the screen.'
                    : '共享屏幕时，所选分辨率为采集上限。请在共享前设置。'}
                </small>
              )}
              <label className="setting-field">
                {en ? 'Frame encoding quality' : '帧编码质量'} · {p.jpeg}
                <input
                  type="range"
                  min="0.05"
                  max="1"
                  step="0.01"
                  value={p.jpeg}
                  onChange={(e) => patch({ jpeg: +e.target.value })}
                />
              </label>
            </>
          )}
          {editVideo && (
            <>
              <h3>{en ? 'Image slicing' : '模型视觉切片'}</h3>
              <small>
                {en
                  ? 'More slices help the model read small details but use more tokens.'
                  : '增加切片有助于识别小字等细节，也会消耗更多 token。'}
              </small>
              {visual && (
                <>
                  {toggle('adaptive', en ? 'Adaptive slicing' : '动态切片', <Scan />)}
                  <small>
                    {en
                      ? 'Automatically adjust the slice count based on frame resolution, up to the limit you set.'
                      : '开启后，系统会根据画面分辨率自动调整切片数，不超过你设置的上限。'}
                  </small>
                </>
              )}
              <label className="setting-field">
                {p.adaptive && visual
                  ? en
                    ? 'Maximum slices'
                    : '最大切片数'
                  : en
                    ? 'Slice count'
                    : '切片数'}
                <select
                  disabled={starting || cameraBusy || slicesLocked}
                  value={p.slices}
                  onChange={(e) => patch({ slices: +e.target.value })}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              {slicesLocked && (
                <small>
                  {en
                    ? 'You can change vision slicing settings after the call.'
                    : '通话结束后可调整视觉切片设置。'}
                </small>
              )}
            </>
          )}
        </div>
      )}
    </Drawer>
  );
}

export type Row = { kind: LogKind; value: string; time: string; id: number };
type HistoryProps = {
  en: boolean;
  close: () => void;
  rows: Row[];
  unitsLog: Unit[];
  live: boolean;
  send?: (text: string) => void;
  draft: string;
  cards: string[];
  show: (i: number) => void;
};
export function Conversation({
  en,
  close,
  rows,
  unitsLog,
  live,
  send,
  draft,
  cards,
  show,
}: HistoryProps) {
  const [units, tab] = useState(false);
  const [text, edit] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const title = en ? 'Conversation' : '对话记录';
  const labels = en
    ? { speech: 'MiniCPM-o', text: 'You', tool: 'Tool call', result: 'Tool result' }
    : { speech: 'MiniCPM-o', text: '你', tool: '工具调用', result: '工具返回' };
  useEffect(() => {
    const el = scroller.current!;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [rows, units, draft, cards.length]);
  return (
    <section className="history-panel" aria-label={title}>
      <Heading {...{ title, en, close }} />
      <div className="panel-tabs">
        <button
          aria-pressed={!units}
          onClick={() => {
            follow.current = true;
            tab(false);
          }}
        >
          {en ? 'Chat' : '对话'}
        </button>
        <button
          aria-pressed={units}
          onClick={() => {
            follow.current = true;
            tab(true);
          }}
        >
          Unit
        </button>
      </div>
      {units ? (
        <UnitView units={unitsLog} live={live} en={en} />
      ) : (
        <div
          className="timeline"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
          }}
        >
          {!rows.length && !draft && (
            <div className="empty-log">
              <MessageSquareText />
              {en ? 'Replies and tool calls appear here.' : '通话后在这里查看模型回复和工具调用。'}
            </div>
          )}
          {rows.map(({ kind, time, value, id }) => (
            <article key={id} data-kind={kind}>
              <header>
                {labels[kind]}
                <time>{time}</time>
              </header>
              {kind === 'tool' || kind === 'result' ? (
                <details>
                  <summary>
                    {kind === 'tool' ? value.split(' ')[0] : en ? 'View result' : '查看结果'}
                  </summary>
                  <pre>{value}</pre>
                </details>
              ) : (
                <p>{value}</p>
              )}
            </article>
          ))}
          {draft && (
            <article>
              <header>MiniCPM-o</header>
              <p>{draft}</p>
            </article>
          )}
          {cards.map((name, i) => (
            <button key={i} onClick={() => show(i)}>
              {name}
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      {send && !units && (
        <form
          className="text-note"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) {
              send(text.trim());
              edit('');
            }
          }}
        >
          <input
            maxLength={360}
            value={text}
            onChange={(e) => edit(e.target.value)}
            placeholder={en ? 'Add a text note…' : '用文字补充信息…'}
          />
          <button aria-label={en ? 'Send' : '发送'} disabled={!text.trim()}>
            <ArrowUp />
          </button>
        </form>
      )}
    </section>
  );
}
