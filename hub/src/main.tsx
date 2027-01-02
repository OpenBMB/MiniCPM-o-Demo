import { createRoot } from 'react-dom/client';
import { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Captions,
  FlipHorizontal2,
  Globe2,
  ScrollText,
  Settings2,
  Languages,
  PanelsTopLeft,
  Eraser,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Video,
  MonitorUp,
  FileVideo,
  VideoOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Wrench,
  X,
  Eye,
  EyeOff,
  RotateCcw,
  CircleHelp,
  SwitchCamera,
} from 'lucide-react';
import { Conversation, Settings, type Row } from './Panels';
import { Clarity } from './Clarity';
import { usePreferences, type Preferences } from './preferences';
import { ordinaryPrompt, referenceVoice, systemPrefix } from './scenes/realtime';
import { createCall, sceneSpec, type CustomPrompt, type Phase, type Source } from './call';
import { VoiceOrb, Cue } from './orb/VoiceOrb';
import type { Turn } from './orb/turn';
import { useCamera } from './useCamera';
import { SceneGuide } from './SceneGuide';
import { sceneDefinition, sceneIds as ids } from './scenes/catalog';
import { rooms } from './scenes/reading/photos';
import { PhotoPicker, usePhoto } from './scenes/reading/upload';
import { UnitRuler } from './UnitView';
import type { Unit } from './units';
import { VideoStage } from './scenes/daily/VideoStage';
import { Result } from './scenes/daily/Cards';
import type { Data, Config } from './scenes/daily/tools';
import './scenes/reading/photo.css';
import './style.css';

import placeholder from './scene-art/placeholder.svg';

const art = import.meta.glob<string>('./scene-art/*.png', { eager: true, import: 'default' });
const daily = {
  zh: {
    title: '日常助手',
    description: '语音聊天、查询信息，或打开视频一起看。',
    help: '开口问天气、查路线、搜索新闻，或让助手列一张清单。工具开关控制本次通话能否查询和展示卡片。',
  },
  en: {
    title: 'Daily Assistant',
    description: 'Talk, look things up or share a live view.',
    help: 'Ask for a forecast, directions, news or a checklist. Enable tools for searches and cards.',
  },
};
const route = () => ids.find((id) => id === location.hash.slice(1));
type Lang = 'zh' | 'en';
function sceneCopy(id: string, ui: Lang, lang: Lang): Copy {
  const definition = sceneDefinition(id);
  if (!definition) return daily[ui];
  return ((lang === 'en' && definition.englishCallCopy) || definition.copy)[ui];
}
function App() {
  const [ui, setUi] = useState<Lang>('en'),
    [lang, setLang] = useState<Lang>('en'),
    [id, go] = useState(route);
  const [config, setConfig] = useState<Config>({
    model: 'MiniCPM-o-5.5',
    ready: false,
    maps: false,
    weather: false,
    iqs: false,
    tavily: false,
  });
  const [focus, highlight] = useState(ids.indexOf(route() ?? 'daily'));
  const step = (n: number) => highlight((i) => Math.min(ids.length - 1, Math.max(0, i + n)));
  const [busy, lock] = useState(false),
    [help, toggle] = useState(false);
  const en = ui === 'en';
  const text = (id: string) => sceneCopy(id, ui, lang);
  useEffect(() => {
    document.documentElement.lang = ui;
  }, [ui]);
  useEffect(() => {
    fetch('/config')
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => toggle(true));
    const change = () => {
      const next = route();
      if (next) highlight(ids.indexOf(next));
      go(next);
      lock(false);
      toggle(false);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return (
    <div className="shell">
      <nav>
        <a href="#" className="brand">
          <AudioLines />
          MiniCPM-o 5.5
        </a>
        <button className="locale" disabled={busy} onClick={() => setUi(en ? 'zh' : 'en')}>
          <Globe2 />
          {en ? '中文' : 'English'}
        </button>
        {!id && (
          <>
            <span className="lang-label">{en ? 'Call language' : '通话语言'}</span>
            <div className="switch">
              {(['zh', 'en'] as const).map((l) => (
                <button disabled={busy} key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>
                  {l === 'zh' ? '中' : 'EN'}
                </button>
              ))}
            </div>
          </>
        )}
        <button className="help" onClick={() => toggle(!help)} aria-label={en ? 'Help' : '使用说明'}>
          <CircleHelp />
          <span>{en ? 'Help' : '使用说明'}</span>
        </button>
      </nav>
      {help && (
        <div className="shade" onClick={() => toggle(false)}>
          <article className="dialog" role="dialog" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => toggle(false)} aria-label="Close">
              <X />
            </button>
            <h2>{id ? text(id).title : en ? 'Getting started' : '使用说明'}</h2>
            {id && <p>{text(id).help}</p>}
            <p>
              {en
                ? 'Start a call to send audio and the selected visuals to the model. Calls and narration use API quota. Daily Assistant can send search terms and, with permission, location to the configured providers.'
                : '开始通话后，麦克风声音和所选画面会发给模型。通话和绘本配音会消耗 API 额度。日常助手可向已配置的服务发送查询内容，使用位置时会请求授权。'}
            </p>
            <p>
              {en
                ? 'Set REALTIME_URL and API_KEY in .env and restart. AMap, WeatherAPI, IQS and Tavily keys are optional.'
                : '在 .env 中填写 REALTIME_URL 和 API_KEY 后重启服务。高德、WeatherAPI、IQS 和 Tavily 密钥可选。'}
            </p>
            {[
              [config.ready, config.model],
              [config.maps, en ? 'AMap' : '高德地图'],
              [config.weather, 'WeatherAPI'],
              [config.iqs, en ? 'IQS (Chinese calls)' : 'IQS（中文通话）'],
              [config.tavily, en ? 'Tavily (English calls)' : 'Tavily（英文通话）'],
            ].map(([on, label]) => (
              <div className="state" key={String(label)}>
                {label}
                <small>{on ? (en ? 'Configured' : '已配置') : en ? 'Not configured' : '未配置'}</small>
              </div>
            ))}
          </article>
        </div>
      )}
      {id ? (
        <Room key={id} {...{ id, lang, setLang, en, config, lock }} copy={text(id)} />
      ) : (
        <main
          className="home"
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              const n = event.key === 'ArrowRight' ? 1 : -1;
              const next = ids[focus + n];
              if (next)
                event.currentTarget
                  .querySelector<HTMLAnchorElement>('.tile[href="#' + next + '"]')
                  ?.focus({ preventScroll: true });
            }
          }}
        >
          <section>
            <h1>{en ? 'What would you like to try today?' : '今天想体验什么？'}</h1>
            <div className="tiles">
              {ids.map((key, i) => (
                <a
                  className="tile"
                  key={key}
                  href={'#' + key}
                  data-current={i === focus}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) highlight(i);
                  }}
                  style={{ '--offset': i - focus } as React.CSSProperties}
                >
                  <img src={art['./scene-art/' + key + '.png'] ?? placeholder} alt="" />
                  <div>
                    <h2>{text(key).title}</h2>
                    <p>{text(key).description}</p>
                  </div>
                </a>
              ))}
            </div>
            <div className="scene-actions">
              <button
                disabled={focus === 0}
                aria-label={en ? 'Previous scene' : '上一个场景'}
                onClick={() => step(-1)}
              >
                <ChevronLeft />
              </button>
              <a href={'#' + ids[focus]}>
                {en
                  ? 'Open ' + text(ids[focus]).title
                  : '进入「' + text(ids[focus]).title + '」'}
                <ArrowRight />
              </a>
              <button
                disabled={focus === ids.length - 1}
                aria-label={en ? 'Next scene' : '下一个场景'}
                onClick={() => step(1)}
              >
                <ChevronRight />
              </button>
            </div>
            <p className="hint">
              {en
                ? 'Try speaking in Chinese to learn English, or switch the call to English to practice Mandarin.'
                : '中文通话可学英语，切到英文通话可学中文。'}
            </p>
          </section>
        </main>
      )}
    </div>
  );
}
type Copy = {
  title: string;
  description: string;
  help: string;
  examples?: string[];
  intro?: string;
  steps?: { title: string; text: string }[];
};
function Room({
  id,
  lang,
  setLang,
  en,
  config,
  lock,
  copy,
}: {
  id: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  en: boolean;
  config: Config;
  lock: (b: boolean) => void;
  copy: Copy;
}) {
  const [phase, phaseSet] = useState<Phase>('idle'),
    [status, setStatus] = useState(''),
    [caption, say] = useState('');
  const [source, select] = useState<Source>('camera'),
    [front, flip] = useState(true),
    [file, fileSet] = useState<File>();
  const [tools, enable] = useState(true),
    [muted, mute] = useState(false),
    [quiet, silence] = useState(false),
    [hide, hideWord] = useState(false);
  const [room, choose] = useState(0),
    photo = usePhoto();
  const media = usePreferences(id);
  const prefs = media.read(tools);
  const [editMode, edit] = useState<string>();
  const [prompts, setPrompts] = useState<Record<string, CustomPrompt>>(() => {
    try {
      return id === 'daily' ? (JSON.parse(localStorage.getItem('duflex.prompts') || '{}') ?? {}) : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (id === 'daily')
      try {
        localStorage.setItem('duflex.prompts', JSON.stringify(prompts));
      } catch {
        /* Private browsing */
      }
  }, [prompts, id]);
  const [videoKey, reloadVideo] = useState(0);
  const [settings, showSettings] = useState(false);
  const [draft, streamText] = useState('');
  const [units, writeUnit] = useState<Unit[]>([]);
  const [logs, write] = useState<Row[]>([]),
    [drawer, open] = useState(false);
  const [cards, setCards] = useState<Data[]>([]),
    [showCards, showResults] = useState(false),
    [index, selectCard] = useState(0),
    [sequence, nextCard] = useState(0);
  const markerId = useRef(0);
  const [mark, setMark] = useState<{ x: number; y: number; id: number }>(),
    [aspect, ratio] = useState(4 / 3);
  const host = useRef<HTMLDivElement>(null),
    video = useRef<HTMLVideoElement>(null),
    call = useRef<ReturnType<typeof createCall> | null>(null);
  const idle = phase === 'idle',
    ended = phase === 'ended',
    live = phase === 'live',
    assistant = id === 'daily',
    definition = sceneDefinition(id),
    judge = definition?.input === 'camera',
    audioOnly = definition?.input === 'audio',
    camera = assistant || judge;
  const [turn, setTurn] = useState<Turn>('listening');
  const hero = useRef<HTMLDivElement>(null),
    dock = useRef<HTMLDivElement>(null);
  const filePreview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const preview = filePreview.current;
    if (!preview || !file || !idle) return;
    const url = URL.createObjectURL(file);
    preview.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, idle, settings]);
  const [time, tick] = useState(0);
  const mirror = front ? prefs.frontMirror : prefs.rearMirror;
  const cam = useCamera(video, en, prefs.cameraWidth);
  useEffect(() => {
    // A fresh video element also detaches the previous file's audio graph.
    if (assistant && !document.hidden) void cam.open(true);
  }, [assistant, videoKey]);
  const [cameraCall, setCameraCall] = useState(false);
  const [switching, setSwitching] = useState(false);
  const needsCamera = judge && source === 'camera' && !cam.on;
  const voiceOnly = assistant && (source === 'audio' || (source === 'camera' && !cam.on));
  useEffect(() => {
    if (!cam.on) setMark(undefined);
  }, [cam.on]);
  const audioFile = source === 'file' && file?.type.startsWith('audio/');
  const fileOnly = source === 'file' && prefs.fileAudio === 'file';
  const videoMode =
    !audioOnly &&
    !audioFile &&
    (idle ? !voiceOnly : cameraCall || !assistant || source === 'screen' || source === 'file');
  const access = { scene: id, language: lang, model: config.model, input: definition?.input };
  const promptKey = [lang, videoMode, assistant && tools].join('-');
  const custom = prompts[promptKey] ?? {};
  const editing = editMode ?? (tools ? 'tools' : 'plain') + (videoMode ? 'Video' : '');
  const editTools = !assistant || editing.startsWith('tools');
  const editVideo = !audioOnly && (!assistant || editing.endsWith('Video'));
  const editKey = [lang, editVideo, assistant && editTools].join('-');
  const screen = source === 'screen';
  async function patch(change: Partial<Preferences>, profile = tools) {
    if (change.cameraWidth && cam.on && profile === tools && change.cameraWidth !== prefs.cameraWidth) {
      if (!(await cam.resize(change.cameraWidth))) return;
    }
    media.patch(change, profile, screen, profile === tools && live && videoMode);
  }
  useEffect(() => {
    call.current?.update(prefs);
  }, [prefs]);
  async function toggleTools() {
    const next = media.read(!tools);
    if (cam.on && next.cameraWidth !== prefs.cameraWidth && !(await cam.resize(next.cameraWidth)))
      return;
    enable(!tools);
  }
  const cameraLabel = en
    ? { off: 'Camera off', opening: 'Camera starting…', on: 'Camera on' }
    : { off: '摄像头已关', opening: '摄像头开启中…', on: '摄像头已开' };
  const cameraAction = en
    ? { off: 'Turn on camera', opening: 'Cancel', on: 'Turn off camera' }
    : { off: '打开摄像头', opening: '取消开启', on: '关闭摄像头' };
  const cameraStatus = en
    ? { idle: 'Local preview only', connecting: 'Connecting…', live: 'Sharing video', ended: '' }
    : { idle: '仅本地预览', connecting: '连接中…', live: '画面发送中', ended: '' };
  const cameraSwitch = (
    <button
      className="camera-switch"
      role="switch"
      aria-label={en ? 'Camera' : '摄像头'}
      disabled={switching}
      aria-checked={cam.on}
      title={cameraAction[cam.state]}
      onClick={() => {
        setStatus('');
        if (cam.on || cam.pending) cam.close();
        else {
          if (assistant && idle) media.sync(false, tools);
          void cam.open(front);
        }
      }}
    >
      {cam.on ? <Video /> : <VideoOff />}
      <span aria-live="polite">{cameraLabel[cam.state]}</span>
      <i />
    </button>
  );
  function toggleMic() {
    if (fileOnly) return;
    call.current?.mute(!muted);
    mute(!muted);
  }
  useEffect(() => {
    if (!live || settings) return;
    const handle = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]'))
        return;
      if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'm') toggleMic();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [live, muted, settings, fileOnly]);
  useEffect(() => {
    if (!live) return;
    const start = Date.now();
    tick(0);
    const timer = setInterval(() => tick(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const mirrorButton = (
    <div className="camera-preview">
      <button
        aria-label={en ? 'Switch camera' : '切换前后镜头'}
        aria-pressed={!front}
        onClick={() => {
          flip(!front);
          void cam.open(!front);
        }}
      >
        <SwitchCamera />
      </button>
      <button
        onClick={() => patch(front ? { frontMirror: !mirror } : { rearMirror: !mirror })}
        aria-pressed={mirror}
        aria-label={en ? 'Mirror' : '镜像'}
      >
        <FlipHorizontal2 />
      </button>
    </div>
  );

  useEffect(() => {
    if (!mark) return;
    const timer = setTimeout(() => setMark(undefined), 3600);
    return () => clearTimeout(timer);
  }, [mark]);
  useEffect(() => {
    const end = () => call.current?.dispose();
    window.addEventListener('pagehide', end);
    return () => {
      window.removeEventListener('pagehide', end);
      end();
    };
  }, []);
  function reset() {
    call.current?.dispose();
    call.current = null;
    phaseSet('idle');
    lock(false);
    setStatus('');
    say('');
    showResults(false);
    setMark(undefined);
  }
  function start() {
    reset();
    if (voiceOnly) cam.close();
    setCameraCall(camera && source === 'camera' && !voiceOnly);
    mute(false);
    silence(false);
    hideWord(false);
    write([]);
    writeUnit([]);
    streamText('');
    let seq = 0;
    setCards([]);
    phaseSet('connecting');
    lock(true);
    const callOptions = {
      id,
      lang,
      en,
      config,
      source: camera && !voiceOnly ? source : ('audio' as Source),
      tools,
      photo: photo.src || rooms[room][2],
      file,
    };
    call.current = createCall({
      ...callOptions,
      prefs,
      custom,
      audioPrompt: prompts[[lang, false, tools].join('-')] ?? {},
      screenEnded: () => {
        cam.close();
        setCameraCall(false);
        select('audio');
      },
      host: host.current!,
      video: video.current!,
      turn: setTurn,
      phase: (v) => {
        phaseSet(v);
        if (v === 'idle' || v === 'ended') {
          cam.close();
          setSwitching(false);
          if (assistant) {
            select('camera');
            fileSet(undefined);
            flip(true);
            enable(true);
            media.sync(false, true);
            setCameraCall(false);
            showResults(false);
            reloadVideo((n) => n + 1);
          }
          streamText('');
          lock(v === 'ended');
          setMark(undefined);
          setTurn('listening');
        }
      },
      status: setStatus,
      caption: say,
      draft: streamText,
      mark: (v) => setMark({ ...v, id: ++markerId.current }),
      units: writeUnit,
      log: (value, kind) => {
        const row = { value, kind, time: new Date().toTimeString().slice(0, 8), id: ++seq };
        write((old) => [...old.slice(-299), row]);
      },
      show: (c) => {
        setCards((prev) => [...prev.slice(-29), c]);
        nextCard((n) => n + 1);
        selectCard(0);
        showResults(true);
      },
    });
    void call.current.start();
  }
  const videoOn = camera && !audioFile && (source === 'camera' ? cam.on : !idle && source !== 'audio');
  const videoPages = assistant && videoOn && (live || cards.length > 0);
  const docked = live && (assistant || judge) && (videoOn || showCards);
  function viewCard(i: number) {
    selectCard(cards.length - 1 - i);
    showResults(true);
  }
  const closeCards = () => showResults(false);
  const videoLabel = en ? 'Video' : '视频';
  const resultsLabel = en ? 'Results' : '结果';
  const screenAvailable = !!navigator.mediaDevices?.getDisplayMedia;
  async function switchVideo() {
    const active = call.current;
    if (!active || switching) return;
    setSwitching(true);
    setStatus('');
    try {
      const target = await active.changeVideo(() => cam.open(front));
      if (!target || call.current !== active) return;
      if (target === 'screen') cam.close();
      setCameraCall(target === 'camera');
      select(target);
    } catch {
      if (call.current === active) setStatus(en ? 'Video source unchanged.' : '未切换画面来源。');
    } finally {
      if (call.current === active) setSwitching(false);
    }
  }
  function changeSource(next: Source) {
    if (next === source) return;
    cam.close();
    setStatus('');
    fileSet(undefined);
    select(next);
    if (camera && (next === 'screen' || next === 'camera')) {
      media.sync(next === 'screen', tools);
      if (assistant && next === 'camera') void cam.open(front);
    }
  }
  const sourceSelect = (
    <select
      disabled={!idle || cam.changing}
      aria-label={en ? 'Source' : '画面来源'}
      value={source}
      onChange={(e) => changeSource(e.target.value as Source)}
    >
      {assistant && <option value="audio">{en ? 'Voice only' : '纯语音'}</option>}
      <option value="camera">{en ? 'Camera' : '摄像头'}</option>
      {screenAvailable && <option value="screen">{en ? 'Screen' : '共享屏幕'}</option>}
      {assistant && <option value="file">{en ? 'Local file' : '本地文件'}</option>}
    </select>
  );
  const filePicker = (
    <div className="video-picker">
      <label>
        <FileVideo size={17} />
        {file?.name || (en ? 'Choose audio or video' : '选择音视频文件')}
        <input
          aria-label={en ? 'Choose audio or video' : '选择音视频文件'}
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (!picked) return;
            if (picked.size > 100 * 1024 * 1024) {
              fileSet(undefined);
              setStatus(en ? 'Choose a file up to 100 MB.' : '请选择不超过 100 MB 的文件。');
              e.target.value = '';
              return;
            }
            setStatus('');
            if (picked.type.startsWith('audio/') && prefs.fileAudio === 'mic')
              void patch({ fileAudio: 'file' });
            fileSet(picked);
          }}
        />
      </label>
      {file && <video ref={filePreview} controls playsInline muted preload="metadata" />}
      <small>
        {prefs.fileAudio === 'mic'
          ? en
            ? 'The model hears your microphone.'
            : '模型接收麦克风声音。'
          : prefs.fileAudio === 'mixed'
            ? en
              ? 'The model hears the file and your microphone.'
              : '模型接收文件与麦克风声音。'
            : en
              ? 'Only the file is sent. The microphone stays off.'
              : '仅发送文件内容，不启用麦克风。'}
      </small>
    </div>
  );
  const history = drawer && (
    <Conversation
      en={en}
      close={() => open(false)}
      rows={logs}
      unitsLog={units}
      live={live}
      draft={draft}
      cards={cards.map(strLabel)}
      show={viewCard}
      send={live && camera && tools ? (text) => call.current?.text(text) : undefined}
    />
  );
  const callLanguage = en ? 'Call language' : '通话语言';
  const settingsLabel = en ? 'Call settings' : '通话设置';
  return (
    <div className="workspace">
      <main className={'activity ' + (hide ? 'room-clean' : '')} data-id={id}>
        <header className="top">
          {live ? (
            <>
              <span className="timer" data-muted={muted}>
                {String(Math.floor(time / 60)).padStart(2, '0')}:{String(time % 60).padStart(2, '0')}
              </span>
              <button
                className="end"
                aria-label={en ? 'End call' : '挂断'}
                onClick={() => call.current?.stop()}
              >
                <PhoneOff />
                <span>{en ? 'End call' : '挂断'}</span>
              </button>
            </>
          ) : (
            <>
              <a href="#" aria-label={en ? 'Back' : '返回'}>
                <ArrowLeft />
              </a>
              <b>{copy.title}</b>
            </>
          )}
          <div className="utilities">
            {videoPages ? (
              <div className="video-tabs" role="group" aria-label={en ? 'Call view' : '通话视图'}>
                <button aria-pressed={!showCards} onClick={closeCards}>
                  {videoLabel}
                </button>
                <button
                  aria-pressed={showCards}
                  disabled={!cards.length}
                  onClick={() => showResults(true)}
                >
                  {resultsLabel}
                </button>
              </div>
            ) : (
              cards.length > 0 && (
                <button
                  aria-label={en ? 'Cards' : '卡片'}
                  aria-pressed={showCards}
                  onClick={() => showResults(!showCards)}
                >
                  <PanelsTopLeft />
                  <span>{en ? 'Cards' : '卡片'}</span>
                  {cards.length}
                </button>
              )
            )}
            <label className="call-language" title={callLanguage}>
              <Languages />
              <span>{callLanguage} · </span>
              {lang === 'zh' ? '中文' : en ? 'English' : '英文'}
              <ChevronDown />
              <select
                aria-label={callLanguage}
                value={lang}
                disabled={!idle}
                onChange={(e) => setLang(e.target.value as Lang)}
              >
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </label>
            <button
              aria-label={en ? 'Conversation' : '对话'}
              aria-expanded={drawer}
              onClick={() => open(!drawer)}
            >
              <ScrollText />
              <span>{en ? 'Chat' : '对话'}</span>
            </button>
            <button
              className="settings-trigger"
              aria-label={settingsLabel}
              aria-haspopup="dialog"
              aria-expanded={settings}
              onClick={() => {
                edit(undefined);
                showSettings(true);
              }}
            >
              <Settings2 />
              <span>{en ? 'Settings' : '设置'}</span>
            </button>
          </div>
        </header>
        <VideoStage
          video={video}
          enabled={videoPages}
          results={showCards}
          card={
            cards.length > index && (
              <Result
                index={cards.length - 1 - index}
                cards={cards}
                select={viewCard}
                key={sequence}
                en={en}
                close={closeCards}
              />
            )
          }
        >
          <div className="activity-scroll">
            {assistant && !docked && !videoOn && !showCards && (
              <div className="voice-stage">
                <div className="orb-slot" ref={hero} />
                {live ? <Cue turn={turn} en={en} /> : idle && <p>{copy.description}</p>}
                {idle && !settings && source === 'file' && filePicker}
              </div>
            )}
            {!assistant && idle && !videoOn && (
              <div className="activity-intro">
                <SceneGuide scene={id} copy={{ intro: copy.intro!, steps: copy.steps! }} />
                {definition?.showExamples && (
                  <div className="examples">
                    {en ? 'Try saying' : '试试这样说'}
                    {copy.examples?.map((text) => (
                      <span key={text}>{text}</span>
                    ))}
                  </div>
                )}
                {judge && (
                  <div
                    className="video-choice"
                    role="group"
                    aria-label={en ? 'Video source' : '选择画面来源'}
                  >
                    <button aria-pressed={source === 'camera'} onClick={() => changeSource('camera')}>
                      <Video />
                      {en ? 'Camera' : '摄像头'}
                    </button>
                    {screenAvailable && (
                      <button aria-pressed={source === 'screen'} onClick={() => changeSource('screen')}>
                        <MonitorUp />
                        {en ? 'Screen' : '共享屏幕'}
                      </button>
                    )}
                  </div>
                )}
                {id === 'reading' && (
                  <PhotoPicker en={en} photo={photo}>
                    <div className="activity-photos">
                      {rooms.map(([zh, eng, url], i) => (
                        <button key={url} onClick={() => choose(i)} aria-pressed={room === i}>
                          <img src={url} alt="" />
                          {en ? eng : zh}
                        </button>
                      ))}
                    </div>
                  </PhotoPicker>
                )}
                {needsCamera && !cam.pending && (
                  <p className="camera-hint">
                    {en
                      ? 'Use the camera switch below to preview before calling.'
                      : '打开下方摄像头开关，先预览再通话。'}
                  </p>
                )}
                {!judge && !audioOnly && (
                  <div className="usage-note">
                    <small>
                      {en
                        ? 'Your voice and the canvas or photo are sent together in video mode.'
                        : '画布或图片会与语音一起发送给模型，按音视频模式计费。'}
                    </small>
                    {id === 'story' && (
                      <small>
                        {en
                          ? 'Narration starts a separate call and uses additional quota. You can stop it at any time.'
                          : '定稿后会另开通话逐页配音，额外使用模型额度，可随时停止。'}
                      </small>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="activity-workspace" hidden={idle || camera}>
              <div className="activity-host" ref={host} />
            </div>
            <div
              className={source === 'camera' && mirror ? 'screen mirrored' : 'screen'}
              hidden={!videoOn}
              style={{
                width: idle
                  ? 'min(90cqw, 640px, calc(75cqh * ' + aspect + '))'
                  : 'min(100cqw, calc(100cqh * ' + aspect + '))',
                aspectRatio: aspect,
              }}
            >
              <video
                key={videoKey}
                ref={video}
                muted
                playsInline
                onResize={(e) => {
                  const v = e.currentTarget;
                  if (v.videoHeight) ratio(v.videoWidth / v.videoHeight);
                }}
              />
              {videoPages && showCards && (
                <button
                  className="expand-video"
                  aria-label={en ? 'Back to video' : '返回视频'}
                  onClick={closeCards}
                />
              )}
              {cam.on && (
                <>
                  <span className="camera-state">
                    {cam.interrupted ? (en ? 'Video interrupted' : '画面已中断') : cameraStatus[phase]}
                  </span>
                  {mirrorButton}
                </>
              )}
              {mark && (
                <i
                  key={mark.id}
                  className="glow"
                  style={{
                    width: 24 * Math.min(1, 1 / aspect) + '%',
                    left: (source === 'camera' && mirror ? 1000 - mark.x : mark.x) / 10 + '%',
                    top: mark.y / 10 + '%',
                  }}
                />
              )}
            </div>
            {live && judge && !videoOn && (
              <div className="voice-stage">
                <div className="orb-slot" ref={hero} />
                <Cue turn={turn} en={en} />
                <p>
                  {id === 'answer'
                    ? en
                      ? 'Turn the camera back on to show the judge your choices.'
                      : '摄像头已关，重新打开即可让裁判看到画面。'
                    : en
                      ? 'Turn the camera back on so the AI can see.'
                      : '摄像头已关，重新打开即可让 AI 看到画面。'}
                </p>
              </div>
            )}
          </div>
        </VideoStage>
        {live && prefs.developer && <UnitRuler units={units} en={en} />}
        {((live && prefs.captions) || cam.error || status || phase === 'connecting') && (
          <div
            className="subtitle"
            data-voice={assistant && live && !docked}
            data-dim={live && !draft && turn !== 'speaking' && !status && !cam.error}
            role="status"
          >
            {cam.error ||
              status ||
              (phase === 'connecting' ? (en ? 'Connecting…' : '正在连接…') : caption.slice(-100))}
          </div>
        )}
        <footer data-idle-daily={(assistant && idle) || undefined}>
          {idle ? (
            <>
              {assistant && (
                <button
                  className="tools"
                  aria-pressed={tools}
                  disabled={cam.changing || cam.pending}
                  onClick={toggleTools}
                  aria-label={en ? 'Tools' : '工具'}
                >
                  <Wrench />
                  <span>{en ? 'Tools' : '工具'}</span>
                  <i />
                </button>
              )}
              <button
                className="primary"
                disabled={
                  photo.pending ||
                  cam.changing ||
                  cam.pending ||
                  needsCamera ||
                  (source === 'file' && !file)
                }
                onClick={start}
              >
                {camera && videoMode ? <Video /> : <Mic />}
                {voiceOnly ? (en ? 'Start voice call' : '开始语音通话') : en ? 'Start call' : '开始通话'}
              </button>
              {camera && (
                <div className="capture-controls">
                  <div className="source">
                    {source === 'camera' && cameraSwitch}
                    <label className="source-menu">
                      {source === 'camera' && <ChevronDown size={18} />}
                      {sourceSelect}
                    </label>
                  </div>
                  {assistant && (screen || (source === 'camera' && (cam.on || cam.pending))) && (
                    <Clarity
                      en={en}
                      width={screen ? prefs.screenWidth : prefs.cameraWidth}
                      disabled={cam.pending || cam.changing}
                      change={(width) => patch(screen ? { screenWidth: width } : { cameraWidth: width })}
                    />
                  )}
                </div>
              )}
            </>
          ) : ended ? (
            <button onClick={reset}>
              <RotateCcw />
              {en ? 'Start over' : '重新开始'}
            </button>
          ) : (
            <>
              {!live && (
                <button className="end" onClick={() => call.current?.stop()}>
                  <PhoneOff />
                  {en ? 'Cancel' : '取消'}
                </button>
              )}
              {live && judge && (
                <button
                  aria-label={en ? 'Clear highlight' : '清除光斑'}
                  disabled={!mark}
                  onClick={() => setMark(undefined)}
                >
                  <Eraser />
                </button>
              )}
              {docked && assistant && !cameraCall && (
                <span className="voice-only">
                  {source === 'screen' ? (
                    <MonitorUp size={16} />
                  ) : source === 'file' ? (
                    <FileVideo size={16} />
                  ) : (
                    <VideoOff size={16} />
                  )}
                  {source === 'audio' || source === 'camera'
                    ? en
                      ? 'Camera off'
                      : '摄像头已关'
                    : source === 'file'
                      ? en
                        ? 'Video file'
                        : '本地视频'
                      : en
                        ? 'Screen'
                        : '共享屏幕'}
                </span>
              )}
              {cameraCall && cameraSwitch}
              {assistant && live && screenAvailable && (cameraCall || screen) && (
                <button
                  className="switch-video"
                  disabled={switching || cam.pending || cam.changing}
                  aria-label={
                    screen
                      ? en
                        ? 'Switch to camera'
                        : '切换到摄像头'
                      : en
                        ? 'Share screen'
                        : '共享屏幕'
                  }
                  title={
                    screen
                      ? en
                        ? 'Switch to camera'
                        : '切换到摄像头'
                      : en
                        ? 'Share screen'
                        : '共享屏幕'
                  }
                  onClick={switchVideo}
                >
                  {screen ? <Video /> : <MonitorUp />}
                </button>
              )}
              {docked && <div className="orb-slot" ref={dock} />}
              {live && (
                <>
                  <button
                    className="caption-toggle"
                    aria-pressed={prefs.captions}
                    aria-label={en ? 'Captions' : '字幕'}
                    onClick={() => patch({ captions: !prefs.captions })}
                  >
                    <Captions />
                  </button>
                  {!fileOnly && (
                    <button aria-pressed={muted} aria-label={en ? 'Mute' : '静音'} onClick={toggleMic}>
                      {muted ? <MicOff /> : <Mic />}
                    </button>
                  )}
                </>
              )}
              {live && (
                <button
                  aria-pressed={quiet}
                  aria-label={en ? 'Speaker' : '扬声器'}
                  onClick={() => {
                    call.current?.silence(!quiet);
                    silence(!quiet);
                  }}
                >
                  {quiet ? <VolumeX /> : <Volume2 />}
                </button>
              )}
              {assistant && !docked && !cameraCall && (source === 'camera' || source === 'audio') && (
                <span className="voice-only">
                  <VideoOff size={16} />
                  {en ? 'Voice only · Camera off' : '纯语音 · 摄像头已关'}
                </span>
              )}
              {id === 'reading' && live && (
                <button onClick={() => hideWord(!hide)}>
                  {hide ? <Eye /> : <EyeOff />}
                  {hide ? (en ? 'Show arrow' : '显示箭头') : en ? 'Hide arrow' : '隐藏箭头'}
                </button>
              )}
            </>
          )}
        </footer>
        {((assistant && (docked || (!videoOn && !showCards))) || (judge && live)) && (
          <VoiceOrb
            turn={live ? turn : 'idle'}
            en={en}
            slot={docked ? dock : hero}
            restore={
              showCards ? closeCards : videoPages && cards.length ? () => showResults(true) : undefined
            }
            actionLabel={videoPages ? (showCards ? videoLabel : resultsLabel) : undefined}
          />
        )}
      </main>
      {history}
      {settings && (
        <Settings
          en={en}
          close={() => showSettings(false)}
          locked={!idle && !ended}
          metrics={call.current?.metrics()}
          elapsed={time}
          phase={phase}
          cameraBusy={cam.changing || cam.pending || switching}
          input={source}
          audioFile={source === 'file' && !file?.type.startsWith('video/')}
          starting={phase === 'connecting'}
          slicesLocked={live && videoMode && editTools === tools}
          editMode={assistant ? editing : undefined}
          edit={edit}
          editVideo={editVideo}
          visual={camera}
          mode={[
            copy.title,
            (en ? 'Reference voice' : '参考音色') + ' (voice=' + referenceVoice(access) + ')',
            editVideo ? (en ? 'Video' : '视频') : en ? 'Audio' : '语音',
            assistant && (editTools ? (en ? 'Tools on' : '工具已开') : en ? 'Tools off' : '工具已关'),
          ]
            .filter(Boolean)
            .join(' · ')}
          prefs={media.read(editTools)}
          patch={(change) => patch(change, editTools)}
          source={
            camera ? (
              <>
                <label className="setting-field">
                  <span>
                    <Video />
                    {en ? 'Video source' : '画面来源'}
                  </span>
                  {sourceSelect}
                </label>
                {idle && source === 'file' && filePicker}
              </>
            ) : null
          }
          prefix={editTools ? systemPrefix(access, editVideo) : ordinaryPrompt}
          task={sceneSpec({ id, lang, config, tools: editTools }).prompt}
          custom={prompts[editKey] ?? {}}
          change={(next) => setPrompts((old) => ({ ...old, [editKey]: next }))}
          reset={async () => {
            if (camera && source !== 'camera') {
              select('camera');
              fileSet(undefined);
            }
            flip(true);
            if (camera) cam.close();
            media.reset();
            setPrompts({});
            enable(true);
            edit(undefined);
          }}
        />
      )}
    </div>
  );
}
function strLabel(c: Data) {
  return String(c.title || c.city || c.type).slice(0, 35);
}
createRoot(document.getElementById('root')!).render(<App />);
