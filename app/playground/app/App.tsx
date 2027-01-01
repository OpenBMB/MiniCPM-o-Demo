import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLines, Camera, Code2, MessagesSquare, SlidersHorizontal, Sparkles } from 'lucide-react';
import logo from '../shared/assets/minicpm-o5-logo.png';
import { LangSwitch } from '../shared/ui/LangSwitch';
import { cases, galleryCases, mainCase } from './registry';
import { Sidebar } from './Sidebar';
import { Experience, type Toggles } from './Experience';
import { Gallery } from './Gallery';
import { SessionArchive, type SessionRecord } from './SessionArchive';
import { GalleryArchive } from './GalleryArchive';
import { hasContent, readyForTitle, requestTitle } from './sessionTitle';
import { SessionController } from '../shared/session/controller';
import { type CaseId, type SessionSettings, type TimelineItem } from '../shared/session/types';
import {
  defaultsFor,
  fcAllowed,
  normalizeMaxSliceNums,
  persistedSettings,
  promptMode,
  defaultContextModes,
} from '../shared/session/options';
import { presetPrompt } from '../shared/session/presets';
import { DEFAULT_JPEG_QUALITY } from '../shared/media/video-frame';
import { Dialog } from '../shared/ui/controls';
import { DeveloperPanel } from '../shared/ui/DeveloperPanel';
import { loadExperienceBootstrap, withExperienceBootstrap, type ExperienceBootstrap } from '../shared/session/experience-bootstrap';
import { publicPath } from '../shared/base-path';
import { connectionPatch } from '../shared/session/connections';
import { applySettingsPreset, loadSettingsPresets } from '../shared/session/settings-presets';
import { mergePresetFields, type SettingsPreset, type SettingsPresetCatalog } from '../shared/settings-presets';
import { CONFIGURED_SPEED_PROBE_URL } from '../shared/network/config';
import { t, setLang, useLang, type Lang } from '../shared/i18n';
import {
  cancelPendingScreenShare,
  onScreenShareEnded,
  stopScreenShare,
  type VideoSource,
} from '../shared/media/screen-share';

function loadSettings(
  baseline: Record<string, SessionSettings>,
  useStored = true,
): Record<string, SessionSettings> {
  if (!useStored) return baseline;
  try {
    const stored = JSON.parse(localStorage.getItem('o5-playground-settings-v2') || '{}');
    const loaded = Object.fromEntries(
      cases.map((c) => [
        c.id,
        {
          ...baseline[c.id],
          ...Object.fromEntries(
            Object.entries(persistedSettings(c.id, stored[c.id] || {})).filter(
              ([, v]) => v !== undefined,
            ),
          ),
          userOverrides: [...new Set([
            ...(baseline[c.id].userOverrides || []),
            ...(stored[c.id]?.userOverrides?.filter(
              (key: string) =>
                !['gallery', 'presetSource', 'shareSource', 'endpoint', 'apiService'].includes(key),
            ) ||
            Object.keys(persistedSettings(c.id, stored[c.id] || {})).filter(
              (key) => stored[c.id]?.[key] !== undefined,
            )),
          ])] as (keyof SessionSettings)[],
          segmentsJson: '',
          toolsJson: '',
          preset: (c.id !== 'audio-duplex' && stored[c.id]?.preset === 'custom')
            ? baseline[c.id].preset : stored[c.id]?.preset || baseline[c.id].preset,
          maxSliceNums: normalizeMaxSliceNums(stored[c.id]?.maxSliceNums ?? baseline[c.id].maxSliceNums),
        },
      ]),
    );
    return loaded;
  } catch {
    return baseline;
  }
}
type Route = { kind: 'main' } | { kind: 'gallery' } | { kind: 'case'; id: CaseId };
type Pending =
  | { kind: 'route'; route: Route }
  | { kind: 'toggles'; toggles: Toggles }
  | { kind: 'lang'; lang: Lang }
  | { kind: 'new' }
  | { kind: 'view'; id: string };

/** 高级选项里的设置：所有体验共用一份，只在这次打开页面期间有效（网站还没有用户的概念）。 */
type Advanced = Pick<
  SessionSettings,
  | 'contextModes'
  | 'speedProbeUrl'
  | 'maxSliceNums'
  | 'playbackDelay'
  | 'audioGapDiagnostics'
  | 'binaryWebSocket'
  | 'webRtc'
  | 'sessionCadenceBoard'
  | 'sessionCadenceScale'
  | 'iosAudioCompatibility'
  | 'debugSidePanel'
  | 'listenBudget'
  | 'speakBudget'
  | 'speakThreshold'
  | 'lockVideoResolution'
  | 'highQualityVideo'
  | 'moderateQualityVideo'
  | 'cameraVga'
  | 'videoFrameEncoding'
  | 'jpegQuality'
  | 'showCaptureResolution'
  | 'recordCameraLocally'
  | 'systemPrefix'
  | 'systemTask'
  | 'systemPrefixVideo'
  | 'systemTaskVideo'
  | 'systemPromptPlain'
  | 'systemPromptPlainVideo'
>;
const languageDefaults: Partial<Advanced> = {
  systemPrefix: null,
  systemTask: null,
  systemPrefixVideo: null,
  systemTaskVideo: null,
  systemPromptPlain: null,
  systemPromptPlainVideo: null,
};
const initialAdvanced: Advanced = {
  contextModes: defaultContextModes(),
  speedProbeUrl: CONFIGURED_SPEED_PROBE_URL,
  maxSliceNums: 2,
  playbackDelay: 200,
  audioGapDiagnostics: true,
  binaryWebSocket: false,
  webRtc: false,
  sessionCadenceBoard: true,
  sessionCadenceScale: 1 / 15,
  iosAudioCompatibility: true,
  debugSidePanel: false,
  listenBudget: 45,
  speakBudget: 25,
  speakThreshold: 0.3,
  lockVideoResolution: true,
  highQualityVideo: false,
  moderateQualityVideo: false,
  cameraVga: false,
  videoFrameEncoding: 'jpeg',
  jpegQuality: DEFAULT_JPEG_QUALITY,
  showCaptureResolution: true,
  recordCameraLocally: false,
  ...languageDefaults,
};
const ADVANCED_KEYS = Object.keys(initialAdvanced) as (keyof Advanced)[];

function normalizeToggles(toggles: Toggles): Toggles {
  return fcAllowed ? toggles : { ...toggles, tools: false };
}

// 每次打开网站都从「工具开、摄像头关」开始，不记上次的选择（网站还没有用户的概念）。
const initialToggles: Toggles = normalizeToggles({ tools: true, camera: false });
const hasGallery = galleryCases.length > 0;

/** 主入口三种体验在两种语言下各用哪个预设。 */
const LANG_PRESETS: Record<Lang, Partial<Record<CaseId, string>>> = {
  zh: { 'audio-duplex': 'chinese_call', 'video-duplex': 'chinese_call', uicard: 'uicard' },
  en: { 'audio-duplex': 'english_call', 'video-duplex': 'english_call', uicard: 'uicard_en' },
  it: { 'audio-duplex': 'italian_call', 'video-duplex': 'italian_call', uicard: 'uicard_it' },
};
/** 让某个体验的设置改用当前语言的预设；预设变了就把已加载的配置清掉，下次开会话重新读。 */
function withLangPreset(value: SessionSettings, id: CaseId, lang: Lang): SessionSettings {
  const preset = LANG_PRESETS[lang][id];
  if (!preset || value.preset === preset) return value;
  return {
    ...value,
    preset,
    configReady: false,
    segmentsJson: '',
    toolsJson: '',
    userOverrides: (value.userOverrides || []).filter(
      (key) => !['preset', 'systemPrompt'].includes(key),
    ),
  };
}
function withLangPresets(all: Record<string, SessionSettings>, lang: Lang) {
  return Object.fromEntries(
    Object.entries(all).map(([id, value]) => [id, withLangPreset(value, id as CaseId, lang)]),
  );
}

function routeFromHash(): Route {
  const hash = location.hash.replace('#', '');
  if (hash === 'gallery') return hasGallery ? { kind: 'gallery' } : { kind: 'main' };
  const item = galleryCases.find((c) => c.id === hash);
  return item ? { kind: 'case', id: item.id } : { kind: 'main' };
}
function caseOf(route: Route, toggles: Toggles): CaseId | null {
  if (route.kind === 'gallery') return null;
  return route.kind === 'case' ? route.id : mainCase(fcAllowed && toggles.tools, toggles.camera);
}
function writeHash(route: Route) {
  const hash = route.kind === 'main' ? '' : route.kind === 'gallery' ? '#gallery' : `#${route.id}`;
  history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
}
function toggleNotice(from: Toggles, to: Toggles, source: VideoSource) {
  const change =
    from.tools !== to.tools
      ? to.tools
        ? t('打开工具')
        : t('关闭工具')
      : source === 'screen'
        ? to.camera
          ? t('打开共享屏幕')
          : t('关闭共享屏幕')
        : to.camera
          ? t('打开摄像头')
          : t('关闭摄像头');
  return t('{change}需要开始一段新的会话，模型将不再记得之前聊过的内容。', { change });
}

function MobilePage({ children }: { children: ReactNode }) {
  return <div className="mobile-page-scroll">{children}</div>;
}

export function App({ mobile = false }: { mobile?: boolean } = {}) {
  const [configuration, setConfiguration] = useState<{
    bootstrap: ExperienceBootstrap | null; catalog: SettingsPresetCatalog;
  } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([loadExperienceBootstrap(), loadSettingsPresets()])
      .then(([bootstrap, catalog]) => {
        if (!active) return;
        const preset = catalog.presets.find((p) => p.id === catalog.defaultPreset)!;
        if (preset.language) setLang(preset.language);
        setConfiguration({ bootstrap, catalog });
      })
      .catch((error) => { if (active) setError(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; };
  }, []);
  if (error) return <div role="alert">{error}</div>;
  if (!configuration) return <div role="status">{t('正在准备体验…')}</div>;
  return <PlaygroundApp mobile={mobile} {...configuration} />;
}

function PlaygroundApp({ mobile, bootstrap, catalog }: {
  mobile: boolean; bootstrap: ExperienceBootstrap | null; catalog: SettingsPresetCatalog;
}) {
  const defaultPreset = catalog.presets.find((p) => p.id === catalog.defaultPreset)!;
  const [initial] = useState(() => {
    const baseline = withExperienceBootstrap(withLangPresets(Object.fromEntries(
      cases.map((item) => [item.id, defaultsFor(item.id, mobile)]),
    ), defaultPreset.language || 'zh'), bootstrap);
    const configured = Object.fromEntries(cases.map((item) => [
      item.id, (() => {
        const value = applySettingsPreset(baseline[item.id], item.id, defaultPreset);
        return { ...value, maxSliceNums: normalizeMaxSliceNums(value.maxSliceNums) };
      })(),
    ]));
    return {
      settings: withExperienceBootstrap(
        loadSettings(configured, !catalog.applyDefaultPresetOnce),
        bootstrap,
      ),
      advanced: (() => {
        const value = mergePresetFields(initialAdvanced, Object.fromEntries(
          Object.entries(defaultPreset.settings).filter(([key]) => ADVANCED_KEYS.includes(key as keyof Advanced)),
        ));
        return { ...value, maxSliceNums: normalizeMaxSliceNums(value.maxSliceNums) };
      })(),
      toggles: normalizeToggles({ ...initialToggles, ...defaultPreset.toggles }),
    };
  });
  const [settingsPresetId, setSettingsPresetId] = useState(catalog.defaultPreset);
  const Page = mobile ? MobilePage : Fragment;
  // 页面语言：切换时系统提示也跟着换，所以当成一次新会话处理（和切工具、摄像头一样）。
  const lang = useLang();
  const [mobileNavigation, setMobileNavigation] = useState(false);
  const toggleMobileNavigation = () => setMobileNavigation((open) => !open);
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [toggles, setToggles] = useState<Toggles>(initial.toggles);
  // 画面来源（摄像头 / 共享屏幕）：只在这次打开网页期间记住；换来源不重开会话。
  const [videoSource, setVideoSource] = useState<VideoSource>('camera');
  const videoSourceRef = useRef(videoSource);
  videoSourceRef.current = videoSource;
  const [revision, setRevision] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  // 电脑版左侧会话记录栏的收起 / 展开，记在浏览器里，刷新后保持。
  const [collapsed, setCollapsedState] = useState(() => {
    try { return localStorage.getItem('playground.sidebarCollapsed') === '1'; } catch { return false; }
  });
  const setCollapsed = (update: (value: boolean) => boolean) =>
    setCollapsedState((value) => {
      const next = update(value);
      try { localStorage.setItem('playground.sidebarCollapsed', next ? '1' : '0'); } catch { /* 隐私模式等存不了就算了 */ }
      return next;
    });
  // 页面窄于 1200 时左边栏只有窄模式（和底部按钮换行的阈值一致）。
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1200px)').matches);
  const [developer, setDeveloper] = useState(false);
  const [dialog, setDialog] = useState<'about' | 'help' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [settings, setSettings] = useState(initial.settings);
  // 会话记录只在这次打开网页期间保留（网站还没有用户的概念）。
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  // recordRef：正在进行、还在接收文本的那条；shownRef：页面上正显示着的那条（结束后仍显示，直到开新会话）。
  const recordRef = useRef<string | null>(null);
  const shownRef = useRef<string | null>(null);
  const sessionCount = useRef(0);
  const agentSessionCounts = useRef<Record<string, number>>({});
  // 每条会话取名到了哪一步：temp 是有内容后取的临时名字，final 是挂断时按整段取的。
  const titleStage = useRef(new Map<string, 'temp' | 'final'>());
  const langRef = useRef(lang);
  langRef.current = lang;
  const id = caseOf(route, toggles);
  const [controller, setController] = useState<SessionController | null>(() =>
    id ? new SessionController(cases.find((c) => c.id === id)!, { mobile }) : null,
  );
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const definition = id ? cases.find((c) => c.id === id)! : null;
  const main = route.kind === 'main';
  // 主入口里交互卡片的摄像头由开关决定。
  // 高级选项整个页面共用一份；前缀段、任务段只在主入口开工具时发出去，Gallery 里的体验保持各自的提示。
  const [advanced, setAdvanced] = useState<Advanced>(initial.advanced);
  const shared = id
    ? {
        ...advanced,
        systemTextActive: main && id === 'uicard',
        systemDefaults: settings.uicard?.segmentsJson || '',
      }
    : null;
  // 主入口关工具的两种模式（纯语音、带画面）：高级选项里改过提示词就用改过的那一份。
  const plainPrompt = !main
    ? null
    : toggles.camera
      ? advanced.systemPromptPlainVideo
      : advanced.systemPromptPlain;
  const currentSettings =
    id && main && id === 'uicard'
      ? { ...settings[id], ...shared, fcVideo: toggles.camera, videoSource }
      : id && {
          ...settings[id],
          ...shared,
          ...(main ? { videoSource } : {}),
          ...(typeof plainPrompt === 'string' ? { systemPrompt: plainPrompt } : {}),
        };
  // 高级选项里要显示「关工具时现在发的是什么」，面板打开时读一次两个预设的原文。
  const [plainPrompts, setPlainPrompts] = useState({ plain: '', plainVideo: '' });
  const presetSource = settings['audio-duplex']?.presetSource || '';
  useEffect(() => {
    if (!developer || !main) return;
    const control = new AbortController();
    const source = { presetSource } as SessionSettings;
    void Promise.all([
      presetPrompt(source, 'audio-duplex', settings['audio-duplex'].preset, control.signal),
      presetPrompt(source, 'video-duplex', settings['video-duplex'].preset, control.signal),
    ])
      .then(([plain, plainVideo]) => setPlainPrompts({ plain, plainVideo }))
      .catch(() => {
        /* 读不到就空着，面板显示「读取中…」 */
      });
    return () => control.abort();
  }, [developer, main, lang, presetSource, settings['audio-duplex'].preset, settings['video-duplex'].preset]);
  useEffect(() => {
    const query = matchMedia('(max-width: 1200px)');
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (controllerRef.current?.busy) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const pageHide = () => controllerRef.current?.stop();
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', pageHide);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', pageHide);
      controllerRef.current?.dispose();
    };
  }, []);
  useEffect(() => {
    const safe = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [
        key,
        persistedSettings(key as CaseId, value),
      ]),
    );
    try {
      localStorage.setItem('o5-playground-settings-v2', JSON.stringify(safe));

    } catch {
      /* storage may be disabled */
    }
  }, [settings]);
  // 主入口和每个 Gallery Agent 分别记会话；开始时新建，结束时保存场景快照。
  useEffect(() => {
    recordRef.current = null;
    shownRef.current = null;
    if (!controller || route.kind === 'gallery') return;
    let started = controller.snapshot().startedAt;
    let timeline = controller.snapshot().timeline;
    let units = controller.snapshot().units;
    let busy = controller.busy;
    const agentId = route.kind === 'case' ? route.id : undefined;
    const tools = agentId ? agentId === 'board' || agentId === 'subagent' : toggles.tools;
    const camera = agentId ? Boolean(currentSettings?.fcVideo || definition?.video) : toggles.camera;
    return controller.subscribe(() => {
      const view = controller.snapshot();
      if (view.startedAt && view.startedAt !== started) {
        started = view.startedAt;
        const record: SessionRecord = {
          id: agentId ? `g_${agentId}_${crypto.randomUUID()}` : `s${Date.now()}`,
          number: agentId
            ? (agentSessionCounts.current[agentId] = (agentSessionCounts.current[agentId] || 0) + 1)
            : ++sessionCount.current,
          ...(agentId ? { agentId } : {}),
          tools,
          camera,
          screen: camera && videoSourceRef.current === 'screen',
          live: true,
          timeline: view.timeline,
          units: view.units,
        };
        recordRef.current = record.id;
        shownRef.current = record.id;
        setSessions((all) => [record, ...all]);
      }
      const current = recordRef.current;
      // 会话 ID / Trace ID 连上后才有：记到这条会话上，回看时高级选项里能看到。
      if (current && (view.sessionId || view.traceId)) {
        setSessions((all) =>
          all.some((item) => item.id === current && (item.sessionId !== (view.sessionId || undefined) || item.traceId !== (view.traceId || undefined)))
            ? all.map((item) =>
                item.id === current
                  ? { ...item, sessionId: view.sessionId || undefined, traceId: view.traceId || undefined }
                  : item,
              )
            : all,
        );
      }
      if (current && (view.timeline !== timeline || view.units !== units)) {
        timeline = view.timeline;
        units = view.units;
        setSessions((all) =>
          all.map((item) =>
            item.id === current ? { ...item, timeline: view.timeline, units: view.units } : item,
          ),
        );
        const context = agentId ? { agent: t(definition!.label), units: view.units } : undefined;
        if (!titleStage.current.has(current) && readyForTitle(view.timeline, context))
          nameSession(current, view.timeline, 'temp', context);
      }
      if (current && busy && !controller.busy) {
        finishRecord(controller, current);
        recordRef.current = null;
      }
      busy = controller.busy;
    });
  }, [controller, route.kind]);
  /** 会话结束：记下最终的文本和卡片。 */
  function finishRecord(target = controller, current = recordRef.current) {
    if (!target || !current) return;
    const view = target.snapshot();
    const cards = target.sceneCards();
    const sceneState = target.sceneArchive();
    setSessions((all) =>
      all.map((item) =>
        item.id === current
          ? { ...item, live: false, timeline: view.timeline, units: view.units, cards, sceneState }
          : item,
      ),
    );
    const agent = galleryCases.find(item => item.id === target.definition.id);
    const context = agent ? { agent: t(agent.label), units: view.units } : undefined;
    if (titleStage.current.get(current) !== 'final' && hasContent(view.timeline, context))
      nameSession(current, view.timeline, 'final', context);
  }
  /** 请小模型给会话取名；挂断时取的名字不会被晚到的临时名字盖掉，取名失败就保留原来的名字。 */
  function nameSession(
    id: string,
    timeline: TimelineItem[],
    stage: 'temp' | 'final',
    context?: Parameters<typeof requestTitle>[2],
  ) {
    titleStage.current.set(id, stage);
    void requestTitle(timeline, langRef.current, context).then((title) => {
      if (!title || titleStage.current.get(id) !== stage) return;
      setSessions((all) => all.map((item) => (item.id === id ? { ...item, title } : item)));
    });
  }
  useEffect(() => {
    function onHash() {
      const next = routeFromHash();
      if (JSON.stringify(next) === JSON.stringify(route)) return;
      if (controller?.busy) {
        writeHash(route);
        setPending({ kind: 'route', route: next });
      } else activate(next, toggles);
    }
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [route, toggles, controller]);
  /** 换到另一个页面或另一种开关组合：旧会话结束，新会话从空白开始。 */
  function activate(nextRoute: Route, nextToggles: Toggles, start = false) {
    activateWithLang(nextRoute, nextToggles, lang, start);
  }
  function activateWithLang(nextRoute: Route, nextToggles: Toggles, nextLang: Lang, start = false) {
    if (nextRoute.kind === 'gallery' && !hasGallery) nextRoute = { kind: 'main' };
    if (nextRoute.kind === 'case') {
      const caseId = nextRoute.id;
      if (!galleryCases.some((c) => c.id === caseId)) nextRoute = { kind: 'main' };
    }
    nextToggles = normalizeToggles(nextToggles);
    const error = controller?.snapshot().error;
    // 画面关了、或离开主入口，就停掉屏幕共享（浏览器那条「正在共享」的提示也随之消失）。
    if (nextRoute.kind !== 'main' || !nextToggles.camera || currentSettings?.inputMode === 'file') stopScreenShare();
    else cancelPendingScreenShare();
    finishRecord();
    recordRef.current = null;
    controller?.dispose();
    setViewing(null);
    const next = caseOf(nextRoute, nextToggles);
    if (next && id) {
      // 各体验各存一份设置；地址和模型跟着当前这份走；主入口的预设跟着页面语言走。
      setSettings((all) => ({
        ...all,
        [next]: withLangPreset(
          {
            ...all[next],
            // Keep local file input when changing audio/video or tools mode, so
            // selecting video files never briefly opens the camera preview.
            ...(currentSettings?.inputMode === 'file'
              ? {
                  inputMode: 'file' as const,
                  userOverrides: [...new Set([...(all[next].userOverrides || []), 'inputMode' as const])],
                  inputFile: Boolean(cases.find((item) => item.id === next)?.video || (next === 'uicard' && nextToggles.camera)) === Boolean(definition?.video || (definition?.protocol === 'fc' && currentSettings.fcVideo))
                    ? currentSettings.inputFile
                    : undefined,
                }
              : {}),
            apiBase: all[next].apiBase || all[id].apiBase,
            modelId:
              all[next].apiBase && all[next].apiBase !== all[id].apiBase
                ? all[next].modelId
                : all[next].modelId || all[id].modelId,
          },
          next,
          nextLang,
        ),
      }));
    }
    const created = next ? new SessionController(cases.find((c) => c.id === next)!, { mobile }) : null;
    // 摄像头打不开等原因自动切回时，保留原来的提示；换到别的页面（Gallery 里的另一个体验）时不带过去。
    const samePage = nextRoute.kind === route.kind && (nextRoute.kind !== 'case' || route.kind !== 'case' || nextRoute.id === route.id);
    if (created && error && samePage) created.setError(error);
    setController(created);
    setRoute(nextRoute);
    setToggles(nextToggles);
    setRevision((v) => v + 1);
    setAutoStart(start);
    setPending(null);
    writeHash(nextRoute);
  }
  function go(next: Route) {
    if (next.kind === 'gallery' && !hasGallery) next = { kind: 'main' };
    if (controller?.busy) setPending({ kind: 'route', route: next });
    else activate(next, toggles);
  }
  function changeToggles(next: Toggles) {
    next = normalizeToggles(next);
    if (controller?.busy) setPending({ kind: 'toggles', toggles: next });
    else activate(route, next);
  }
  /** 视频来源在开始会话时固定。 */
  function changeVideoSource(next: VideoSource) {
    if (controller?.busy) return;
    setVideoSource(next);
    if (next === 'camera') stopScreenShare();
  }
  /** 用户在浏览器自带的「停止共享」条上停了共享：当作关掉画面；正在对话就接着开一段不带画面的新会话。 */
  const screenEndedRef = useRef(() => {});
  screenEndedRef.current = () => {
    if (route.kind !== 'main' || !toggles.camera || videoSource !== 'screen') return;
    setPending(null);
    activate(route, { ...toggles, camera: false }, Boolean(controller?.busy));
  };
  useEffect(() => onScreenShareEnded(() => screenEndedRef.current()), []);
  function cancelPending() {
    // 为了打开共享屏幕已经选好了屏幕，但又取消了开新会话：把共享停掉。
    if (pending?.kind === 'toggles' && pending.toggles.camera && !toggles.camera) stopScreenShare();
    setPending(null);
  }
  function changeLang(next: Lang) {
    if (next === lang) return;
    if (controller?.busy) setPending({ kind: 'lang', lang: next });
    else applyLang(next);
  }
  /** 换语言：先切文字和预设，再按新语言重开一段会话（提示词随语言）。回看记录时只切文字。 */
  function applyLang(next: Lang) {
    setLang(next);
    setSettings((all) => withLangPresets(all, next));
    // 前缀段、任务段跟着语言换回新语言的默认；budget、播放缓冲不变。
    setAdvanced((value) => ({ ...value, ...languageDefaults }));
    setPending(null);
    if (viewing) return;
    activateWithLang(route, toggles, next);
  }
  /** Presets assign only declared fields; the resulting settings remain freely editable. */
  function applyPreset(preset: SettingsPreset) {
    if (controller?.busy || controller?.snapshot().recordingPending || controller?.snapshot().configLoading) return;
    finishRecord();
    recordRef.current = null;
    shownRef.current = null;
    controller?.dispose();
    if (preset.language) setLang(preset.language);
    setAdvanced((current) => {
      const value = mergePresetFields(current, Object.fromEntries(
        Object.entries(preset.settings).filter(([key]) => ADVANCED_KEYS.includes(key as keyof Advanced)),
      ));
      return { ...value, maxSliceNums: normalizeMaxSliceNums(value.maxSliceNums) };
    });
    setSettings((all) => Object.fromEntries(cases.map((item) => [
      item.id, (() => {
        const value = applySettingsPreset(all[item.id], item.id, preset);
        return { ...value, maxSliceNums: normalizeMaxSliceNums(value.maxSliceNums) };
      })(),
    ])));
    const nextToggles = normalizeToggles({ ...toggles, ...preset.toggles });
    if ((preset.settings.inputMode ?? currentSettings?.inputMode) === 'file') {
      stopScreenShare();
      setVideoSource('camera');
    } else if (!nextToggles.camera) stopScreenShare();
    else cancelPendingScreenShare();
    if (preset.toggles) setToggles(nextToggles);
    setViewing(null);
    setPending(null);
    setAutoStart(false);
    const nextId = caseOf(route, nextToggles);
    setController(nextId ? new SessionController(cases.find((c) => c.id === nextId)!, { mobile }) : null);
    setRevision((value) => value + 1);
  }
  function newSession() {
    // 旧会话保存在各自的侧栏中；空闲时可直接开始新会话。
    if (controller?.busy) setPending({ kind: 'new' });
    else startFresh();
  }
  /** 「新对话」：回到刚打开网页时的样子（「自然对话」初始页），不沿用上一段的卡片制作 / 视频 / 屏幕共享状态。 */
  function startFresh() {
    if (route.kind === 'case') return activate(route, toggles);
    setVideoSource('camera');
    stopScreenShare();
    activate({ kind: 'main' }, initial.toggles);
  }
  function openSession(next: string) {
    if (next === viewing) return;
    if (!viewing && next === shownRef.current) return;
    if (controller?.busy) setPending({ kind: 'view', id: next });
    else showSession(next);
  }
  function showSession(next: string) {
    finishRecord();
    recordRef.current = null;
    controller?.stop();
    setPending(null);
    setViewing(next);
  }
  function confirmPending() {
    if (!pending) return;
    if (pending.kind === 'toggles') activate(route, pending.toggles, true);
    else if (pending.kind === 'lang') applyLang(pending.lang);
    else if (pending.kind === 'view') showSession(pending.id);
    else if (pending.kind === 'route') activate(pending.route, toggles);
    else startFresh();
  }
  /** 体验页（以及回看页的高级选项）改设置：高级选项里的项全页共用，其余只改当前体验。 */
  function handleSettings(patch: Partial<SessionSettings>) {
    if (!definition || !controller) return;
    if (patch.inputMode === 'file' && !controller.busy) {
      stopScreenShare();
      setVideoSource('camera');
    }
    // 高级选项里切 Omni 摄像头、或摄像头打不开时，都按主入口的摄像头开关处理。
    if (main && definition.id === 'uicard' && patch.fcVideo !== undefined) {
      const { fcVideo, ...rest } = patch;
      if (fcVideo !== toggles.camera) changeToggles({ ...toggles, camera: fcVideo });
      if (!Object.keys(rest).length) return;
      patch = rest;
    }
    const own = Object.fromEntries(
      Object.entries(patch).filter(
        ([key]) => !ADVANCED_KEYS.includes(key as keyof Advanced),
      ),
    ) as Partial<SessionSettings>;
    if (Object.keys(own).length !== Object.keys(patch).length) {
      // 只收高级选项里的手动修改；加载预设时带回来的默认值不覆盖它。
      if (patch.configReady === undefined) {
        const picked = Object.fromEntries(
          Object.entries(patch).filter(([key]) =>
            ADVANCED_KEYS.includes(key as keyof Advanced),
          ),
        );
        setAdvanced((value) => ({ ...value, ...picked }));
      }
      if (!Object.keys(own).length) return;
      patch = own;
    }
    const target = definition.id;
    setSettings((all) => {
      const connectionKeys = ['apiBase', 'modelId', 'apiKey', 'apiKeyBase'];
      const changesConnection = connectionKeys.some((key) => key in patch);
      // All pages share the API connection. Active sessions must end first.
      if (changesConnection && controller.busy) return all;
      return Object.fromEntries(Object.entries(all).map(([caseId, current]) => [caseId, {
        ...current,
        ...(caseId === target ? patch : {}),
        ...(changesConnection ? connectionPatch(current, patch) : {}),
        userOverrides: caseId !== target ? current.userOverrides : patch.userOverrides ??
          (patch.configReady === undefined
            ? [...new Set([...(current.userOverrides || []), ...(Object.keys(patch) as (keyof SessionSettings)[])])]
            : current.userOverrides),
      }]));
    });
  }
  const heading = main ? '' : t(definition?.label || '');
  const viewedRecord = sessions.find((item) => item.id === viewing);
  const navigation = (
    <Sidebar
      collapsed={mobile ? false : collapsed || narrow}
      onCollapse={mobile || narrow ? undefined : () => setCollapsed((v) => !v)}
      onNew={() => { setMobileNavigation(false); newSession(); }}
      sessions={sessions}
      active={viewing || shownRef.current}
      onOpen={(id) => { setMobileNavigation(false); openSession(id); }}
    />
  );
  return (
    <div
      className={`playground-app${mobile ? ' mobile-playground' : ''}${mobile && mobileNavigation ? ' nav-open' : ''}`}
      style={{ '--case-accent': definition?.accent || '#5a96ae' } as React.CSSProperties}
    >
      {/* 手机版会话记录：左侧边栏，展开时把整页推到右边（设计稿），再点「会话记录」按钮收起 */}
      {mobile && (
        <>
          <aside className={`mobile-navigation ${mobileNavigation ? 'open' : ''}`} aria-label={t('会话记录')} aria-hidden={!mobileNavigation} inert={!mobileNavigation}>
            {navigation}
          </aside>
          {mobileNavigation && <div className="mobile-navigation-shade" onClick={() => setMobileNavigation(false)} />}
        </>
      )}
      <Page>
      {mobile ? (
        <>
          {/* 手机版顶栏（新版设计稿）：左边标志（点开会话记录抽屉），右边「中 / EN」和高级选项 */}
          <header className="mobile-app-header">
            <button className="mobile-brand" type="button" aria-label={`MiniCPM-o 5.5 · ${t('会话记录')}`} aria-expanded={mobileNavigation} onClick={toggleMobileNavigation}>
              <img src={logo} alt="MiniCPM-o 5.5" draggable={false} />
            </button>
            <div className="mobile-header-actions">
              <LangSwitch onChange={changeLang} />
              {/* Gallery 页没有会话可调：点「高级选项」回到对话页再打开（和电脑版一样） */}
              {(viewedRecord || definition || route.kind === 'gallery') && (
                <button
                  type="button"
                  className={`mobile-settings ${developer ? 'pressed' : ''}`}
                  aria-label={t('高级选项')}
                  title={t('高级选项')}
                  aria-expanded={developer}
                  onClick={() => {
                    if (!viewedRecord && route.kind === 'gallery') { setDeveloper(true); go({ kind: 'main' }); }
                    else setDeveloper(!developer);
                  }}
                >
                  <SlidersHorizontal size={20} />
                </button>
              )}
            </div>
          </header>
        </>
      ) : navigation}
      {viewedRecord ? (
        viewedRecord.agentId ? <GalleryArchive
          key={viewing}
          definition={cases.find(item => item.id === viewedRecord.agentId)!}
          record={viewedRecord}
          onNew={() => activate({ kind: 'case', id: viewedRecord.agentId! }, toggles)}
          onLang={changeLang}
          desk={mobile ? undefined : {
            onGallery: () => go({ kind: hasGallery ? 'gallery' : 'main' }),
            openHelp: () => setDialog('help'),
            onDeveloper: () => { setDeveloper(true); go({ kind: 'main' }); },
          }}
        /> : <SessionArchive
          mobile={mobile}
          key={viewing}
          record={viewedRecord}
          onNew={startFresh}
          // 手机版回看不显示右侧「对话 / Unit」区（屏幕放不下）；顶部和对话页一样有「会话记录」「Gallery」。
          showSide={!mobile && advanced.debugSidePanel === true}
          onHistory={mobile ? toggleMobileNavigation : undefined}
          onGallery={hasGallery ? () => go({ kind: 'gallery' }) : undefined}
          openHelp={() => setDialog('help')}
          developer={developer}
          setDeveloper={setDeveloper}
          developerPanel={
            controller && currentSettings ? (
              <DeveloperPanel
                settings={currentSettings}
                mobile={mobile}
                onSettings={handleSettings}
                controller={controller}
                view={controller.snapshot()}
                onClose={() => setDeveloper(false)}
                plainPrompts={plainPrompts}
                currentMode={promptMode(toggles.tools, toggles.camera)}
                presetCatalog={catalog}
                settingsPresetId={settingsPresetId}
                onSettingsPresetIdChange={setSettingsPresetId}
                onApplySettingsPreset={() => applyPreset(catalog.presets.find((p) => p.id === settingsPresetId)!)}
                sessionInfo={{ sessionId: viewedRecord.sessionId, traceId: viewedRecord.traceId }}
              />
            ) : undefined
          }
          onLang={changeLang}
        />
      ) : route.kind === 'gallery' || !definition || !controller || !currentSettings ? (
        <Gallery
          onOpen={(next) => go({ kind: 'case', id: next })}
          onBack={() => go({ kind: 'main' })}
          onLang={changeLang}
          onHistory={mobile ? toggleMobileNavigation : undefined}
          // 电脑版：顶栏和主入口同一条；Gallery 页没有会话可调，「高级选项」回到对话页再打开。
          desk={mobile ? undefined : {
            openHelp: () => setDialog('help'),
            onDeveloper: () => { setDeveloper(true); go({ kind: 'main' }); },
          }}
        />
      ) : (
        <Experience
          mobile={mobile}
          key={`${definition.id}-${revision}`}
          definition={definition}
          settings={currentSettings}
          onSettings={handleSettings}
          controller={controller}
          developer={developer}
          setDeveloper={setDeveloper}
          openHelp={() => setDialog('help')}
          heading={heading}
          toggles={main ? toggles : undefined}
          onToggles={main ? changeToggles : undefined}
          videoSource={videoSource}
          onVideoSource={main ? changeVideoSource : undefined}
          onGallery={main && hasGallery ? () => go({ kind: 'gallery' }) : undefined}
          onHistory={mobile ? toggleMobileNavigation : undefined}
          onBack={main ? undefined : () => go({ kind: 'gallery' })}
          onHome={main ? undefined : () => go({ kind: 'main' })}
          onLang={changeLang}
          autoStart={autoStart}
          presetCatalog={catalog}
          settingsPresetId={settingsPresetId}
          onSettingsPresetIdChange={setSettingsPresetId}
          onApplySettingsPreset={() => applyPreset(catalog.presets.find((p) => p.id === settingsPresetId)!)}
          plainPrompts={plainPrompts}
          currentMode={main ? promptMode(toggles.tools, toggles.camera) : undefined}
        />
      )}
      {pending && (
        <Dialog
          title={
            pending.kind === 'toggles' || pending.kind === 'new' || pending.kind === 'lang'
              ? t('开始一段新的会话？')
              : t('离开当前会话？')
          }
          onClose={cancelPending}
        >
          <p>
            {pending.kind === 'toggles'
              ? toggleNotice(toggles, pending.toggles, videoSource)
              : pending.kind === 'lang'
                ? t(
                    '切换语言需要开始一段新的会话，模型将不再记得之前聊过的内容。',
                  )
                : t('当前会话将结束，麦克风和摄像头会关闭，模型将不再记得之前聊过的内容。')}
          </p>
          <div className="dialog-actions">
            <button className="secondary-button" autoFocus onClick={cancelPending}>
              {t('取消')}
            </button>
            <button className="primary-button" onClick={confirmPending}>
              {pending.kind === 'route' || pending.kind === 'view'
                ? t('结束并离开')
                : t('开始新会话')}
            </button>
          </div>
        </Dialog>
      )}
      {dialog && (
        <Dialog
          title={dialog === 'about' ? t('一个窗口，探索更多可能') : t('使用说明')}
          onClose={() => setDialog(null)}
        >
          {dialog === 'about' ? (
            <>
              <div className="about-brand">
                <Sparkles size={28} />
                <strong>
                  MiniCPM-o <span>5.5</span>
                </strong>
              </div>
              <p>
                {fcAllowed
                  ? t('看见眼前的世界，听懂自然的对话，在交流中调用工具、完成任务。')
                  : t('看见眼前的世界，听懂自然的对话。')}
              </p>
              <div className="about-features">
                <span>
                  <MessagesSquare size={17} />
                  {t('多模态对话')}
                </span>
                <span>
                  <AudioLines size={17} />
                  {t('实时双工')}
                </span>
                <span>
                  <Camera size={17} />
                  {t('视觉理解')}
                </span>
                {fcAllowed && (
                  <span>
                    <Code2 size={17} />
                    {t('Agent 工具')}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <ol className="help-steps">
                <li>
                  <strong>{t('开始对话')}</strong>
                  <p>
                    {t(
                      '点中间的「开始对话」，允许使用麦克风，然后像平时聊天一样说话就行。它说话的时候你可以随时插话。',
                    )}
                  </p>
                </li>
                <li>
                  <strong>{fcAllowed ? t('工具和摄像头') : t('摄像头')}</strong>
                  <p>
                    {fcAllowed
                      ? t(
                          '底部两个开关：打开「工具」，它能查天气、搜索、看地图，并把结果做成卡片展示；打开「摄像头」，它能看到你眼前的画面。',
                        )
                      : t('底部开关打开「摄像头」，它能看到你眼前的画面。')}
                  </p>
                </li>
                <li>
                  <strong>{t('对话中')}</strong>
                  <p>
                    {fcAllowed
                      ? t(
                          '「结束对话」右边的小麦克风可以暂时闭麦，对话不会断。对话中切换工具或摄像头，会结束这一段、重新开始一段。',
                        )
                      : t('「结束对话」右边的小麦克风可以暂时闭麦，对话不会断。对话中切换摄像头，会结束这一段、重新开始一段。')}
                  </p>
                </li>
                <li>
                  <strong>{t('回看对话')}</strong>
                  <p>{t('结束后的对话会留在左边的会话记录里，刷新网页后清空。')}</p>
                </li>
              </ol>
            </>
          )}
          <div className="dialog-actions">
            <button className="primary-button" onClick={() => setDialog(null)}>
              {dialog === 'help' ? t('知道了') : t('开始探索')}
            </button>
          </div>
        </Dialog>
      )}
      </Page>
    </div>
  );
}
