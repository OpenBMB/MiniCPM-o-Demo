import type { SettingsPresetCatalog } from '../shared/settings-presets';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Info,
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  Pause,
  Play,
  Ear,
  FlipHorizontal,
  SwitchCamera,
  Captions,
  Plug,
  ArrowLeft,
  LayoutGrid,
  Monitor,
  Wrench,
  Volume2,
  X,
  Video,
  VideoOff,
  MessageSquareText,
  PanelLeft,
} from 'lucide-react';
import type { CaseDefinition, SessionPhase, SessionSettings } from '../shared/session/types';
import { defaultsFor, fcAllowed, type PromptMode } from '../shared/session/options';
import { SessionController } from '../shared/session/controller';
import { MobileCameraPreview } from '../mobile/CameraPreview';
import { DeveloperPanel } from '../shared/ui/DeveloperPanel';
import { EndpointNotice } from '../shared/ui/EndpointPicker';
import { SceneHost } from '../shared/ui/SceneHost';
import { NetworkStatus } from '../shared/ui/NetworkStatus';
import { SessionCadenceBoard } from '../shared/ui/SessionCadenceBoard';
import { Transcript } from '../shared/ui/Transcript';
import { UnitView } from '../shared/ui/UnitView';
import { ViewSwitch, type SideView } from '../shared/ui/ViewSwitch';
import { DesignIcon } from '../shared/ui/DesignIcon';
import { Orb } from '../shared/ui/Orb';
import { CallSubtitles, ConversationRecord, conversationLines } from '../shared/ui/CallSubtitles';
import { UnitRuler } from '../shared/ui/UnitRuler';
import orbIdle from '../shared/assets/orb-idle.gif';
import orbListening from '../shared/assets/orb-listening.gif';
import orbSpeaking from '../shared/assets/orb-speaking.gif';
import orbQuerying from '../shared/assets/orb-querying.gif';
import { GalleryStage } from './GalleryStage';
import { DeskHeader } from './DeskHeader';
import { Composer } from '../shared/ui/Composer';
import { Dialog, IconButton } from '../shared/ui/controls';
import { capturedVideoSize, negotiateVideoSlices, supportsVideoSlices, videoSliceCount, waitForCaptureSize, type VideoSize } from '../shared/media/video-slices';
import { useVideoFileSize } from '../shared/media/use-video-file-size';
import { LangSwitch } from '../shared/ui/LangSwitch';
import { openLiveCamera } from '../shared/media/ordinary';
import type { Lang } from '../shared/i18n';
import { t } from '../shared/i18n';
import { EXAMPLES_BY_LANGUAGE, presetLanguage } from '../../standalone/web/quick-settings.js';
import {
  screenShareSupported,
  subscribeScreenShare,
  screenAudioStatus,
  setScreenAudioEnabled,
  screenStream,
  cancelPendingScreenShare,
  stopScreenShare,
  startScreenShare,
  updateScreenResolution,
  type VideoSource,
} from '../shared/media/screen-share';

// 文字都经过 t()，随页面语言切换；每次渲染时取，所以写成函数而不是常量。
const phaseLabel = (phase: SessionPhase) =>
  (
    ({
      idle: t('准备就绪'),
      connecting: t('正在连接'),
      queued: t('等待接入'),
      listening: t('正在聆听'),
      speaking: t('正在回答'),
      generating: t('正在思考'),
      error: t('连接未完成'),
    }) as Record<SessionPhase, string>
  )[phase];

/** 主入口开始对话之前，球下面固定显示的话，不随工具、摄像头开关变。 */
const mainIdleTitle = () => t('自然对话');
/**
 * 开始对话前选好的「字幕」「麦克风」：切换卡片制作 / 视频会重建这个组件（key 变了），
 * 所以记在模块里，切换模式后不丢；点「开始对话」时按它进入对话。
 */
const callPrefs = { captions: null as boolean | null, muted: false, videoFull: null as boolean | null };
const SHOW_DESK_PREVIEW_CONTROLS = false;
const mainIdleHint = () => t('打开麦克风，随时开口，也随时打断。');

/** 底部“字幕”按钮：截图里的圆角框 + CC，不用 lucide 默认的横线图标。 */
function CcIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={Math.round(size * 0.75)}
      viewBox="0 0 24 18"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="1" y="1" width="22" height="16" rx="3.5" />
        <path d="M10.02 7.23A2.5 2.5 0 1 0 10.02 10.77" />
        <path d="M17.52 7.23A2.5 2.5 0 1 0 17.52 10.77" />
      </g>
    </svg>
  );
}

export interface Toggles {
  tools: boolean;
  camera: boolean;
}

export function Experience({
  mobile = false,
  definition,
  settings,
  onSettings,
  controller,
  developer,
  setDeveloper,
  openHelp,
  heading,
  toggles,
  onToggles,
  videoSource = 'camera',
  onVideoSource,
  onGallery,
  onHistory,
  onBack,
  onHome,
  onLang,
  autoStart,
  presetCatalog,
  settingsPresetId,
  onSettingsPresetIdChange,
  onApplySettingsPreset,
  plainPrompts,
  currentMode,
}: {
  mobile?: boolean;
  definition: CaseDefinition;
  settings: SessionSettings;
  onSettings: (patch: Partial<SessionSettings>) => void;
  controller: SessionController;
  developer: boolean;
  setDeveloper: (value: boolean) => void;
  openHelp: () => void;
  heading: string;
  /** 主入口的两个开关；Gallery 里的体验不传。 */
  toggles?: Toggles;
  onToggles?: (next: Toggles) => void;
  /** 主入口会话开始前选择的画面来源。 */
  videoSource?: VideoSource;
  onVideoSource?: (source: VideoSource) => void;
  onGallery?: () => void;
  /** 手机版：打开「会话记录」抽屉（对应电脑版左侧栏）。 */
  onHistory?: () => void;
  onBack?: () => void;
  /** Gallery 体验页（电脑版）：顶栏的 Agent Gallery 按钮显示为按下，点击回到主入口的对话页。 */
  onHome?: () => void;
  /** 右上角的「中 / EN」切换。 */
  onLang: (next: Lang) => void;
  /** 为真时，配置与模型就绪后自动开始一次会话（切换开关后新建会话用）。 */
  autoStart?: boolean;
  presetCatalog: SettingsPresetCatalog;
  settingsPresetId: string;
  onSettingsPresetIdChange: (id: string) => void;
  onApplySettingsPreset: () => void;
  /** 高级选项里显示关工具两种模式的提示词原文用。 */
  plainPrompts?: { plain: string; plainVideo: string };
  /** 页面现在处在主入口的哪种模式（工具 × 画面）；Gallery 里的体验不传。 */
  currentMode?: PromptMode;
}) {
  const view = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const cardAreaId = useId();
  const [cardsCollapsed, setCardsCollapsed] = useState(false);
  const [draft, setDraft] = useState('');
  const [sceneReady, setSceneReady] = useState(false);
  const [now, setNow] = useState(Date.now());
  // 右侧对话区：「对话」是整理过的内容，「Unit」是模型每一秒的裸输出（只有 Agent 协议有 Unit）。
  const [sideView, setSideView] = useState<SideView>('chat');
  const [subtitles, setSubtitles] = useState(true);
  // 电脑版主入口底部的「字幕」开关，以及字幕区的折叠 / 展开。
  // 没手动选过时：手机版默认打开字幕，电脑版默认关闭。
  const [captions, setCaptionsState] = useState(callPrefs.captions ?? mobile);
  const setCaptions = (value: boolean) => {
    callPrefs.captions = value;
    setCaptionsState(value);
  };
  // 开始前选的麦克风开 / 关（对话中以会话自己的静音状态为准）
  const [startMuted, setStartMutedState] = useState(callPrefs.muted);
  const setStartMuted = (value: boolean) => {
    callPrefs.muted = value;
    setStartMutedState(value);
  };
  const [captionsOpen, setCaptionsOpen] = useState(false);
  // 右上角「对话记录」：打开后盖在会话区上，显示和字幕一样的内容，你说的话靠右、O5.5 的回答靠左。
  const [recordOpen, setRecordOpen] = useState(false);
  // 电脑版的「对话记录」按钮：本次会话有聊天内容才显示；内容被清空（如开了新对话）时顺手把打开的记录也关掉。
  const hasChat = conversationLines(view.timeline).length > 0;
  useEffect(() => {
    if (!mobile && !hasChat) setRecordOpen(false);
  }, [mobile, hasChat]);
  const [preview, setPreview] = useState<{ key: string; stream: MediaStream } | null>(null);
  const handedOffVideo = useRef<MediaStream | null>(null);
  const currentPreview = useRef<typeof preview>(null);
  const previewAbort = useRef<AbortController | null>(null);
  const sliceRequest = useRef<AbortController | null>(null);
  const [negotiatingSlices, setNegotiatingSlices] = useState(false);
  const negotiatedCamera = useRef<{ key: string; constraints: MediaTrackConstraints } | null>(null);
  const [choosingScreen, setChoosingScreen] = useState(false);
  const screenRequest = useRef<AbortController | null>(null);
  const [sliceWarning, setSliceWarning] = useState('');
  const warned = useRef('');
  const [pageActive, setPageActive] = useState(true);
  const pageActiveRef = useRef(true);
  const [previewFolded, setPreviewFolded] = useState(false);
  const [capture, setCapture] = useState<{ stream: MediaStream; size: VideoSize } | null>(null);
  // 手机版：摄像头的 <video> 只建一次，铺满 / 小窗切换时把同一个元素挪到新位置，画面和发给模型的帧都不断（电脑版照旧）
  const video = useRef<HTMLVideoElement | null>(null);
  if (mobile && !video.current) {
    const element = document.createElement('video');
    element.muted = true;
    element.playsInline = true;
    element.autoplay = true;
    element.setAttribute('playsinline', '');
    video.current = element;
  }
  const observeCaptureSize = useCallback((element: HTMLVideoElement) => {
    const update = () => {
      const { srcObject } = element;
      const size = capturedVideoSize(element);
      setCapture(size && srcObject instanceof MediaStream &&
        srcObject.getVideoTracks().some((track) => track.readyState === 'live')
        ? { stream: srcObject, size }
        : null);
    };
    const clear = () => setCapture(null);
    element.addEventListener('loadeddata', update);
    element.addEventListener('resize', update);
    element.addEventListener('emptied', clear);
    update();
    return () => {
      element.removeEventListener('loadeddata', update);
      element.removeEventListener('resize', update);
      element.removeEventListener('emptied', clear);
    };
  }, []);
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (!element) return;
    const stopObserving = observeCaptureSize(element);
    return () => {
      stopObserving();
      video.current = null;
      setCapture(null);
    };
  }, [observeCaptureSize]);
  const videoHost = useCallback((host: HTMLSpanElement | null) => {
    const element = video.current;
    if (!host || !element) return;
    host.appendChild(element);
    if (element.srcObject) void element.play().catch(() => {});
    return observeCaptureSize(element);
  }, [observeCaptureSize]);
  const videoBox = useRef<HTMLDivElement>(null);
  const live = controller.busy;
  const fc = definition.protocol === 'fc';
  const wantsVideo = definition.video || (fc && settings.fcVideo);
  const screen = settings.videoSource === 'screen';
  const { highQualityVideo, moderateQualityVideo } = settings;
  const liveVideo = wantsVideo && settings.inputMode === 'live';
  const previewKey = JSON.stringify([
    screen, highQualityVideo, moderateQualityVideo,
    !screen && settings.frontCamera, !screen && settings.recordCameraLocally,
    !screen && settings.cameraVga, mobile,
  ]);
  const capturePending = negotiatingSlices || choosingScreen;
  const previewReady = Boolean(liveVideo && pageActive && !capturePending && preview?.key === previewKey &&
    capture && capture.stream === preview.stream);
  const shownSize = liveVideo && (live || previewReady) && capture?.size;
  const captureSize = shownSize ? `${shownSize.width} × ${shownSize.height}` : '';
  const videoFile = wantsVideo && settings.inputMode === 'file' ? settings.inputFile : undefined;
  const fileSize = useVideoFileSize(videoFile);
  const sliceSize = (settings.inputMode === 'file' ? fileSize : shownSize) || null;
  const validateSlices = true;
  const incompatibleSlice = Boolean(validateSlices && sliceSize &&
    !supportsVideoSlices(sliceSize, settings.maxSliceNums));
  const videoReady = () => {
    if (screenRequest.current || sliceRequest.current) return false;
    if (!liveVideo) return !videoFile || fileSize != null;
    const prepared = currentPreview.current;
    const element = video.current;
    if (!pageActiveRef.current || prepared?.key !== previewKey || element?.srcObject !== prepared.stream ||
      !prepared.stream.getVideoTracks().some((track) => track.readyState === 'live')) return false;
    const size = capturedVideoSize(element);
    return Boolean(size && shownSize && size.width === shownSize.width && size.height === shownSize.height);
  };
  const videoStartBlocked = capturePending || (liveVideo && !previewReady) || (Boolean(videoFile) && fileSize == null);
  const sharedAudio = useSyncExternalStore(subscribeScreenShare, screenAudioStatus);
  const [sourceMenu, setSourceMenu] = useState(false);
  const sourceMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sourceMenu) return;
    const close = (event: PointerEvent) => {
      if (!sourceMenuRef.current?.contains(event.target as Node)) setSourceMenu(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [sourceMenu]);
  // 视频铺满会话区时，可以把整个会话区（画面 + 底部按钮栏 + 字幕）切成浏览器全屏，像视频网站的全屏播放。
  const deskStageRef = useRef<HTMLDivElement>(null);
  const [stageFullscreen, setStageFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setStageFullscreen(Boolean(deskStageRef.current) && document.fullscreenElement === deskStageRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  function toggleStageFullscreen() {
    setSourceMenu(false);
    if (document.fullscreenElement) void document.exitFullscreen();
    else deskStageRef.current?.requestFullscreen?.().catch((error) => controller.setError(error));
  }
  /** The browser picker can finish after the user leaves or selects a different source. */
  function cancelScreenRequest() {
    if (!screenRequest.current) return;
    screenRequest.current.abort();
    screenRequest.current = null;
    cancelPendingScreenShare();
    setChoosingScreen(false);
  }
  async function requestScreen() {
    if (screenRequest.current) return false;
    const request = new AbortController();
    screenRequest.current = request;
    setChoosingScreen(true);
    try {
      await startScreenShare(settings);
      if (request.signal.aborted) return false;
      if (controller.busy) {
        stopScreenShare();
        return false;
      }
      return true;
    } catch (error) {
      if (!request.signal.aborted && !['NotAllowedError', 'AbortError'].includes((error as Error)?.name))
        controller.setError(error);
      return false;
    } finally {
      if (screenRequest.current === request) {
        screenRequest.current = null;
        setChoosingScreen(false);
      }
    }
  }
  async function toggleVideo() {
    if (!toggles || !onToggles || sliceRequest.current) return;
    cancelScreenRequest();
    if (settings.inputMode === 'live' && !toggles.camera && videoSource === 'screen' && !(await requestScreen())) return;
    onToggles({ ...toggles, camera: !toggles.camera });
  }
  async function pickSource(source: VideoSource) {
    setSourceMenu(false);
    if (!toggles || !onToggles || controller.busy || sliceRequest.current || settings.inputMode !== 'live') return;
    if (source === 'camera') cancelScreenRequest();
    if (source === 'screen' && !(await requestScreen())) return;
    onVideoSource?.(source);
    if (!toggles.camera) onToggles({ ...toggles, camera: true });
  }
  useEffect(() => { if (live && !mobile) setSourceMenu(false); }, [live, mobile]);
  const active = ['listening', 'speaking'].includes(view.phase);
  useEffect(() => {
    if (!view.startedAt || !live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [view.startedAt, live]);
  useEffect(() => controller.updateSettings(settings), [controller, settings]);
  useEffect(() => {
    const hide = () => {
      pageActiveRef.current = false;
      setPageActive(false);
      previewAbort.current?.abort();
      sliceRequest.current?.abort();
      cancelScreenRequest();
      stopScreenShare();
      setCapture(null);
    };
    const show = () => {
      pageActiveRef.current = true;
      setPageActive(true);
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      if (screenRequest.current) {
        screenRequest.current.abort();
        cancelPendingScreenShare();
      }
      sliceRequest.current?.abort();
    };
  }, []);
  useLayoutEffect(() => {
    if (!pageActive || !liveVideo || live || !video.current) return;
    handedOffVideo.current = null;
    if (negotiatedCamera.current?.key !== previewKey) negotiatedCamera.current = null;
    const request = new AbortController();
    previewAbort.current = request;
    const { signal } = request;
    const element = video.current;
    let stream: MediaStream | null = null;
    const release = () => {
      if (!stream) return;
      if (!screen) stream.getTracks().forEach((track) => track.stop());
      if (element.srcObject === stream) element.srcObject = null;
    };
    setPreview(null);
    setCapture(null);
    void (async () => {
      if (screen) {
        stream = screenStream();
        if (!stream) return;
        await updateScreenResolution({ highQualityVideo, moderateQualityVideo });
      } else {
        stream = await openLiveCamera(settings.frontCamera, settings, mobile);
        if (!signal.aborted && negotiatedCamera.current) {
          await stream.getVideoTracks()[0]?.applyConstraints(negotiatedCamera.current.constraints).catch(() => {});
        }
      }
      if (signal.aborted) {
        if (!screen) stream.getTracks().forEach((track) => track.stop());
        return;
      }
      element.removeAttribute('src');
      element.srcObject = stream;
      element.style.transform = !screen && settings.frontCamera !== settings.mirror ? 'scaleX(-1)' : 'none';
      await element.play();
      const size = await waitForCaptureSize(element, stream, signal);
      if (signal.aborted) return;
      if (!size) throw new Error(t('视频预览尚未准备好。'));
      const prepared = { stream, key: previewKey };
      currentPreview.current = prepared;
      setPreview(prepared);
      setCapture({ stream, size });
    })().catch((error) => {
      if (signal.aborted) return;
      release();
      if (!controller.busy) {
        controller.setError(error);
        if (fc && !screen) onSettingsRef.current({ fcVideo: false });
      }
    });
    return () => {
      request.abort();
      sliceRequest.current?.abort();
      currentPreview.current = null;
      if (handedOffVideo.current !== stream) release();
    };
  }, [controller, pageActive, liveVideo, live, previewKey]);
  useEffect(() => {
    if (!live && video.current && !screen)
      video.current.style.transform = settings.frontCamera !== settings.mirror ? 'scaleX(-1)' : 'none';
  }, [live, screen, settings.frontCamera, settings.mirror]);

  useEffect(() => {
    if (live || capturePending) return;
    if (videoFile && fileSize === null) {
      const key = `${videoFile.name}-${videoFile.lastModified}-error`;
      if (warned.current !== key) {
        warned.current = key;
        setSliceWarning(t('无法读取视频文件的分辨率。请选择可播放的视频文件。'));
      }
      return;
    }
    if (!sliceSize) return;
    if (!incompatibleSlice) {
      warned.current = '';
      return;
    }
    const { width, height } = sliceSize;
    const key = `${preview?.stream.id || videoFile?.name}-${width}x${height}-${settings.maxSliceNums}`;
    if (key === warned.current) return;
    warned.current = key;
    setSliceWarning(t('{size} 下，设为 {requested} 实际会切 {actual} 片。请调整切片数或采集分辨率。', {
      size: `${width} × ${height}`,
      requested: settings.maxSliceNums,
      actual: videoSliceCount(sliceSize, settings.maxSliceNums),
    }));
  }, [live, capturePending, sliceSize, incompatibleSlice, preview, videoFile, fileSize, settings.maxSliceNums]);

  async function chooseVideoSlices(limit: SessionSettings['maxSliceNums']) {
    if (controller.busy || screenRequest.current || sliceRequest.current) return;
    const prepared = currentPreview.current;
    const element = video.current;
    const size = prepared && element?.srcObject === prepared.stream && capturedVideoSize(element);
    if (!prepared || prepared.key !== previewKey || !element || !size) return;
    if (supportsVideoSlices(size, limit)) {
      onSettingsRef.current({ maxSliceNums: limit });
      return;
    }
    if (settings.lockVideoResolution !== false || (!screen && settings.cameraVga)) return;
    const request = new AbortController();
    sliceRequest.current = request;
    setNegotiatingSlices(true);
    try {
      const accepted = await negotiateVideoSlices(element, prepared.stream, limit, screen, request.signal);
      if (request.signal.aborted || currentPreview.current !== prepared) return;
      if (!accepted) throw new Error(t('当前视频源无法协商到可切 {n} 片的分辨率。', { n: limit }));
      const track = prepared.stream.getVideoTracks()[0];
      if (!screen && track) negotiatedCamera.current = { key: prepared.key, constraints: track.getConstraints() };
      onSettingsRef.current({ maxSliceNums: limit });
    } catch (error) {
      if (!request.signal.aborted)
        setSliceWarning(error instanceof Error ? error.message : String(error));
    } finally {
      if (sliceRequest.current === request) {
        sliceRequest.current = null;
        setNegotiatingSlices(false);
      }
    }
  }

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onSettingsRef = useRef(onSettings);
  onSettingsRef.current = onSettings;
  useEffect(() => {
    controller.onDraft = setDraft;
    controller.onSettings = (patch) => onSettingsRef.current(patch);
    return () => {
      controller.onSettings = undefined;
      controller.onDraft = undefined;
    };
  }, [controller]);
  useEffect(() => {
    if (fc && !sceneReady) return;
    const current = settingsRef.current;
    let active = true;
    void controller
      .loadPreset(
        current,
        current.preset && current.preset !== 'custom' ? current.preset : undefined,
        'initialize',
      )
      .then((patch) => {
        if (active)
          onSettingsRef.current(
            !fc
              ? patch
              : current.configReady || current.preset === 'custom'
                ? {
                    ...patch,
                    ...current,
                    apiBase: settingsRef.current.apiBase,
                    modelId: settingsRef.current.modelId,
                  }
                : patch,
          );
      })
      .catch((error) => {
        if (active) controller.setError(error);
      });
    return () => {
      active = false;
    };
  }, [controller, sceneReady, fc]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!settingsRef.current.apiBase) return;
      const patch = await controller.loadModels(settingsRef.current);
      if (active && Object.keys(patch).length) onSettingsRef.current(patch);
    };
    void load();
    return () => {
      active = false;
    };
  }, [controller, settings.apiBase, settings.modelId]);
  const sceneReadyRef = useRef(sceneReady);
  sceneReadyRef.current = sceneReady;
  const videoReadyRef = useRef(videoReady);
  videoReadyRef.current = videoReady;
  const startRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!autoStart) return;
    const deadline = Date.now() + 30000;
    const timer = setInterval(() => {
      const s = settingsRef.current;
      const snapshot = controller.snapshot();
      if (controller.busy || snapshot.error) return clearInterval(timer);
      const configured = fc ? sceneReadyRef.current && Boolean(s.segmentsJson) : s.configReady;
      if (configured && !snapshot.configLoading && controller.modelsReady(s) && videoReadyRef.current()) {
        clearInterval(timer);
        void startRef.current();
      } else if (Date.now() > deadline) {
        clearInterval(timer);
        controller.setError(t('新会话没能自动开始，请手动点击开始。'));
      }
    }, 200);
    return () => clearInterval(timer);
  }, [autoStart, controller, fc]);
  const elapsed = view.startedAt ? Math.max(0, Math.floor((now - view.startedAt) / 1000)) : 0;
  // 只显示当前会话已经进行的时长；会话结束由服务端通知。
  const duration = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const currentText = [...view.messages].reverse().find((m) => m.role === 'assistant')?.text;
  async function start() {
    if (view.configLoading || view.recordingPending || !videoReady()) return;
    if (!fc && !settings.configReady) {
      setDeveloper(true);
      controller.setError(t('请先加载此体验的应用配置。'));
      return;
    }
    const apiMissing = !settings.apiBase;
    if (apiMissing || (fc && !settings.segmentsJson)) {
      setDeveloper(true);
      controller.setError(
        apiMissing
          ? t('请填写 API 地址。')
          : t('先加载当前场景配置，即可开始体验。'),
      );
      return;
    }
    try {
      // 开始前选了「关麦克风」：先静音再连接，麦克风一打开就是静音状态
      if (startMuted !== controller.snapshot().muted) controller.mute();
      await controller.start(settings, video.current, () => {
        // The first input must use the same stream that supplied the preview.
        handedOffVideo.current = currentPreview.current?.stream || null;
        return handedOffVideo.current;
      });
    } catch (error) {
      controller.setError(error);
      setDeveloper(true);
    }
  }
  startRef.current = start;
  /** 「外部事件」场景：把输入框里的文字注入正在进行的会话。 */
  async function send(text: string) {
    try {
      return await controller.send(text);
    } catch (error) {
      controller.setError(error);
      return false;
    }
  }
  const working = live || view.dirty;
  const main = Boolean(toggles);
  // 手机版画面铺满 / 小窗：视频按钮右下角箭头菜单里切换，和「卡片制作」无关；没选过时按以前的默认（关着卡片制作才铺满）
  const [mobileVideoFull, setMobileVideoFullState] = useState(callPrefs.videoFull);
  const setMobileVideoFull = (value: boolean) => {
    callPrefs.videoFull = value;
    setMobileVideoFullState(value);
  };
  const videoFull = main && wantsVideo && (!mobile || (mobileVideoFull ?? !toggles?.tools));
  const canCollapseCards = videoFull && fc;
  const statusText = view.paused
    ? t('已暂停')
    : view.forceListen
      ? t('强制聆听')
      : view.muted
        ? t('麦克风已静音')
        : phaseLabel(view.phase);
  const unitLag = Number(view.metrics.unit_lag);
  const lastGapMs = Number(view.metrics.last_gap_ms);
  const health = Number.isInteger(unitLag) && unitLag >= 3
    ? { level: 'critical', text: t('回复滞后 {n} Unit', { n: unitLag }), detail: t('可能是网络或服务端处理延迟。') }
    : Number.isFinite(lastGapMs) && lastGapMs >= 500
      ? { level: 'critical', text: t('音频断裂 {n} ms', { n: Math.round(lastGapMs) }), detail: t('播放缓冲曾经耗尽。') }
      : (Number.isInteger(unitLag) && unitLag >= 2)
        ? { level: 'warning', text: t('回复稍有滞后 {n} Unit', { n: unitLag }), detail: t('正在观察响应是否追上。') }
        : Number.isFinite(lastGapMs) && lastGapMs > 10
          ? { level: 'warning', text: t('检测到音频间隔 {n} ms', { n: Math.round(lastGapMs) }), detail: t('这是播放侧观测到的间隔。') }
          : null;
  const sessionActions = (
    <>
      {active && (
        <IconButton className={`dock-tool ${view.paused ? 'muted' : ''}`} label={view.paused ? t('继续（模型记得之前的内容）') : t('暂停（保留记忆）')} onClick={() => controller.pause()}>
          {view.paused ? <Play size={16} /> : <Pause size={16} />}
        </IconButton>
      )}
      {active && !fc && (
        <IconButton className={`dock-tool ${view.forceListen ? 'muted' : ''}`} label={view.forceListen ? t('取消强制聆听') : t('强制聆听')} onClick={() => controller.forceListen()}><Ear size={16} /></IconButton>
      )}
    </>
  );
  const eventComposer = definition.id === 'standalone' && (
    <Composer
      value={draft}
      onChange={setDraft}
      onSend={send}
      onStop={() => controller.stop()}
      busy={false}
      sendDisabled={!live || view.phase === 'connecting' || view.phase === 'queued'}
      attachments={false}
      placeholder={t('输入要注入的外部消息…')}
      textActions={
        <div className="event-examples" aria-label={t('外部消息示例')}>
          {(EXAMPLES_BY_LANGUAGE[presetLanguage(settings.preset)] || []).map(
            (text: string, index: number) => (
              <button
                type="button"
                className="secondary-button"
                key={text}
                title={text}
                onClick={() => setDraft(text)}
              >
                {t(index === 0 ? '快递已送达' : '下午 3:30')}
              </button>
            ),
          )}
        </div>
      }
    />
  );
  // 外部消息输入框与场景内容共用展示区，底部仅保留会话控制。
  const dock = (
    <>
      <div className="live-controls">
        {!main && (
          <div className="dock-side">
            <span className="dock-live-dot" />
            <span>{live ? statusText : t('准备好，就开始吧')}</span>
          </div>
        )}
        <div className="main-live-controls">
          <div className="dock-group left">
            {toggles && onToggles && (
              <div className="mode-toggles" role="group" aria-label={t('对话能力')}>
                {(
                  [
                    ['tools', t('工具'), Wrench],
                    videoSource === 'screen'
                      ? (['camera', t('屏幕'), Monitor] as const)
                      : (['camera', t('摄像头'), Camera] as const),
                  ] as const
                ).filter(([key]) => fcAllowed || key !== 'tools').map(([key, label, Icon]) => {
                  const busy = view.phase === 'connecting' || view.phase === 'queued';
                  const button = (
                    <button
                      key={key}
                      role="switch"
                      aria-label={label}
                      aria-checked={toggles[key]}
                      className={`mode-toggle ${toggles[key] ? 'on' : ''}`}
                      disabled={busy}
                      title={`${label}${t('：')}${toggles[key] ? t('已开启，点击关闭') : t('已关闭，点击开启')}`}
                      onClick={() =>
                        key === 'camera'
                          ? void toggleVideo()
                          : onToggles({ ...toggles, [key]: !toggles[key] })
                      }
                    >
                      <Icon size={15} />
                      <span className="mode-label">{label}</span>
                      <span className="mode-switch" aria-hidden="true">
                        <span />
                      </span>
                    </button>
                  );
                  // 画面开关旁边的小箭头：选摄像头还是共享屏幕（手机上不能共享屏幕，就没有箭头）。
                  if (key !== 'camera' || settings.inputMode !== 'live' || !onVideoSource || !screenShareSupported()) return button;
                  return (
                    <div
                      key={key}
                      className={`mode-toggle-group ${toggles.camera ? 'on' : ''}`}
                      ref={sourceMenuRef}
                    >
                      {button}
                      <button
                        className="mode-source"
                        aria-label={t('选择画面来源')}
                        title={t('选择画面来源')}
                        aria-expanded={sourceMenu}
                        disabled={busy}
                        onClick={() => setSourceMenu(!sourceMenu)}
                      >
                        <ChevronDown size={14} />
                      </button>
                      {sourceMenu && (
                        <div className="source-menu" role="menu">
                          {(
                            [
                              ['camera', t('摄像头'), Camera],
                              ['screen', t('共享屏幕'), Monitor],
                            ] as const
                          ).map(([source, text, SourceIcon]) => (
                            <button
                              key={source}
                              role="menuitemradio"
                              aria-checked={videoSource === source}
                              className={videoSource === source ? 'selected' : ''}
                              onClick={() => void pickSource(source)}
                            >
                              <SourceIcon size={15} />
                              <span>{text}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <button
            className={`start-button ${live ? 'stop' : ''}`}
            onClick={() => (live ? controller.stop() : void start())}
            aria-label={live ? t('结束对话') : t('开始对话')}
            title={live ? t('结束对话') : t('开始对话')}
            disabled={view.configLoading || view.recordingPending || (!live && videoStartBlocked) || (fc && !sceneReady)}
          >
            {live ? t('结束对话') : t('开始对话')}
          </button>
          <div className="dock-group right">
            {sessionActions}
            {active &&
              (settings.inputMode === 'live' || settings.fileAudioMode !== 'file') && (
                <IconButton
                  className={`dock-tool ${view.muted ? 'muted' : ''}`}
                  label={
                    view.muted
                      ? t('打开麦克风（继续录入我的声音）')
                      : t('闭麦（不录入我的声音，会话不结束）')
                  }
                  onClick={() => controller.mute()}
                >
                  {view.muted ? <MicOff size={16} /> : <Mic size={16} />}
                </IconButton>
              )}
            {live && (
              <span
                className={`audio-bars ${view.muted ? 'silent' : ''}`}
                aria-label={t('麦克风音量')}
              >
                {[0.45, 0.8, 1, 0.65, 0.4].map((factor, i) => (
                  <i
                    key={i}
                    style={{ height: `${5 + Math.min(view.micLevel * 400, 24) * factor}px` }}
                  />
                ))}
              </span>
            )}
          </div>
        </div>
        {!main && (
          <div className="dock-side right">
            <button onClick={() => setDeveloper(true)}>
              <Plug size={14} />
              {settings.apiBase ? t('连接设置') : t('配置连接')}
            </button>
          </div>
        )}
      </div>
    </>
  );
  // 手机版的摄像头小窗可以放大，盖在卡片区上。
  const [camLarge, setCamLarge] = useState(false);
  const [camLargeBox, setCamLargeBox] = useState<React.CSSProperties | null>(null);
  const sideCameraBox = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!camLarge) return;
    const place = () => {
      const box = sideCameraBox.current;
      const stage = box?.offsetParent as HTMLElement | null;
      if (!box || !stage) return;
      const target = [...stage.querySelectorAll<HTMLElement>('.uc-card-slot, .stage-focus')].find(
        (el) => el.getBoundingClientRect().height > 40,
      );
      if (!target) return;
      const area = stage.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      setCamLargeBox({ top: rect.top - area.top, left: rect.left - area.left, width: rect.width, height: rect.height, right: 'auto' });
    };
    place();
    const resize = new ResizeObserver(place);
    const stage = sideCameraBox.current?.offsetParent;
    if (stage) resize.observe(stage);
    window.addEventListener('resize', place);
    return () => { resize.disconnect(); window.removeEventListener('resize', place); };
  }, [camLarge]);
  useEffect(() => {
    if (!wantsVideo) setCamLarge(false);
  }, [wantsVideo]);
  const videoPanel = (
    <div
      className={`video-panel ${mobile ? 'mobile-video-preview' : ''} ${working || liveVideo || previewReady ? 'shown' : 'dormant'} ${previewFolded ? 'folded' : ''}`}
      ref={videoBox}
    >
      {mobile ? <span className="video-host" ref={videoHost} /> : <video ref={attachVideo} playsInline muted autoPlay />}
      {mobile && <MobileCameraPreview videoRef={video} />}
      {settings.inputMode === 'live' && settings.showCaptureResolution !== false && captureSize && (
        <span className="capture-resolution" aria-label={t('采集分辨率 · {size}', { size: captureSize })}>
          {captureSize}
        </span>
      )}
      {screen && settings.inputMode === 'live' && sharedAudio !== 'off' && (
        <div className="screen-audio-controls" role="status">
          {sharedAudio === 'unavailable' ? (
            <span>{t('未获取共享声音，仅使用麦克风。请重新共享并勾选共享音频。')}</span>
          ) : (
            <label>
              <input
                type="checkbox"
                checked={sharedAudio !== 'disabled'}
                onChange={(event) => setScreenAudioEnabled(event.target.checked)}
              />
              {t('共享声音')}
              <span>
                {sharedAudio === 'silent'
                  ? t('共享音轨暂时无声')
                  : sharedAudio === 'disabled'
                    ? t('已关闭')
                    : live
                      ? t('已与麦克风混合送入模型')
                      : t('开始对话后与麦克风混合')}
              </span>
            </label>
          )}
          <small>
            {t('建议共享其他标签页并戴耳机，避免模型听到自己的回答。闭麦保留共享声音。')}
          </small>
        </div>
      )}
      <div className="video-label">
        {screen ? <Monitor size={13} /> : <Camera size={13} />}
        {view.camera
          ? t('实时画面')
          : previewReady
            ? t('预览')
            : t('摄像头未开启')}
      </div>
      {!view.camera && !previewReady && (
        <div className="video-empty">
          <Camera size={28} />
          <p>{liveVideo && !view.error ? t('正在准备画面…') : t('开始后，共享眼前的画面')}</p>
        </div>
      )}
      {live && subtitles && (
        <div
          className="fullscreen-subtitles"
          style={{ height: `${settings.screenSubtitleHeight}%` }}
        >
          {view.messages
            .filter((m) => m.role === 'assistant')
            .slice(-12)
            .map((m, i, all) => (
              <p
                key={m.id}
                style={{
                  opacity:
                    all.length === 1
                      ? settings.screenSubtitleBottom / 100
                      : (settings.screenSubtitleTop +
                          ((settings.screenSubtitleBottom - settings.screenSubtitleTop) * i) /
                            (all.length - 1)) /
                        100,
                }}
              >
                {m.text}
              </p>
            ))}
        </div>
      )}
      {live && (
        <IconButton
          className="video-subtitles"
          label={subtitles ? t('隐藏字幕') : t('显示字幕')}
          onClick={() => setSubtitles(!subtitles)}
        >
          <Captions size={16} />
        </IconButton>
      )}
      <button className="preview-fold text-button" onClick={() => setPreviewFolded(!previewFolded)}>
        {previewFolded ? t('展开预览') : t('折叠预览')}
      </button>
      {/* 手机版：两种视频模式（铺满 / 右上角小窗）都有一个切换前后摄像头的圆按钮，切换不重开会话 */}
      {mobile && !screen && !live && previewReady && (
        <button
          type="button"
          className="mobile-flip-camera"
          aria-label={t('翻转摄像头（前置 / 后置）')}
          title={t('翻转摄像头（前置 / 后置）')}
          onClick={() =>
            onSettings({
              frontCamera: !settings.frontCamera,
              ...(fc ? { mirror: !settings.frontCamera } : {}),
            })
          }
        >
          <SwitchCamera size={videoFull ? 20 : 16} />
        </button>
      )}
      {/* 手机版用上面的圆按钮翻转摄像头。 */}
      {/* 电脑版画面上的「翻转摄像头 / 左右翻转画面」两个按钮先隐藏（代码保留，把 SHOW_DESK_PREVIEW_CONTROLS 改成 true 即恢复） */}
      {SHOW_DESK_PREVIEW_CONTROLS && !mobile && (!videoFull || canCollapseCards) && !screen && !live && previewReady && (
        <div className="preview-controls">
          <IconButton
            label={t('翻转摄像头（前置 / 后置）')}
            onClick={() => onSettings({ frontCamera: !settings.frontCamera })}
          >
            <SwitchCamera size={16} />
          </IconButton>
          <IconButton
            label={t('左右翻转画面')}
            onClick={() =>
              live ? controller.mirrorCamera() : onSettings({ mirror: !settings.mirror })
            }
          >
            <FlipHorizontal size={16} />
          </IconButton>
        </div>
      )}
      <div className="fullscreen-controls">
        <button
          className="secondary-button"
          disabled={!live && videoStartBlocked}
          onClick={() => (live ? controller.stop() : void start())}
        >
          {live ? t('结束') : t('开始')}
        </button>
        {active && !fc && (
          <>
            <button className="secondary-button" onClick={() => controller.pause()}>
              {view.paused ? t('继续') : t('暂停')}
            </button>
            <button className="secondary-button" onClick={() => controller.forceListen()}>
              {view.forceListen ? t('取消强制聆听') : t('强制聆听')}
            </button>
          </>
        )}
        <button className="secondary-button" onClick={() => void document.exitFullscreen()}>
          {t('退出全屏')}
        </button>
      </div>
      {mobile && camLarge && (
        <button type="button" className="mobile-cam-shrink" onClick={() => setCamLarge(false)}>
          <Minimize2 size={16} />
          <span>{t('收回小窗')}</span>
        </button>
      )}
      {!videoFull && !(mobile && camLarge) && (
        <IconButton
          className="video-expand"
          label={t('全屏预览')}
          onClick={() => {
            if (mobile && desk && !videoFull) setCamLarge(true);
            else videoBox.current?.requestFullscreen?.().catch((error) => controller.setError(error));
          }}
        >
          <Maximize2 size={16} />
        </IconButton>
      )}
    </div>
  );
  // 右侧面板里摄像头下面的对话记录（老版主入口，以及电脑版开着卡片制作时）。
  const sideFeed = (
    <>
      {fc && (
        <div className="side-head">
          <ViewSwitch value={sideView} onChange={setSideView} />
        </div>
      )}
      {fc && sideView === 'units' ? (
        <UnitView
          units={view.units}
          empty={
            <p className="transcript-hint">
              {live
                ? t('等模型处理第一个 Unit')
                : t('开始对话后，这里按 Unit 列出模型每一秒收到的事件和生成的内容。')}
            </p>
          }
        />
      ) : (
        <Transcript
          items={view.timeline}
          onFocusCard={fc ? (id) => controller.focusCard(id) : undefined}
          empty={
            <p className="transcript-hint">
              {live ? t('我在听，说说看吧') : t('开始对话后，我说的话会出现在这里。')}
            </p>
          }
        />
      )}
    </>
  );
  // ---- 电脑版主入口（新版设计稿）----
  // 开始前：中间「自然对话」动图 + 底部「开始对话」；对话中：动图分「聆听中 / 回答中」，
  // 底部一排圆形按钮：卡片制作 · 字幕 · 退出 · 视频 · 麦克风。
  // 电脑版视频铺满会话区，卡片浮在画面上。
  // 手机版主入口用同一套舞台，只是排成竖屏：顶部两枚胶囊按钮、底部按钮换顺序、开卡片制作时摄像头缩成右上角小窗。
  const desk = main;
  useEffect(() => {
    if (!videoFull && document.fullscreenElement && document.fullscreenElement === deskStageRef.current)
      void document.exitFullscreen();
  }, [videoFull]);
  const sideCamera = desk && wantsVideo && !videoFull;
  // 高级选项里打开「启用调试对话Unit」时，右侧显示改版前的「对话 / Unit」面板（手机屏幕放不下，只在电脑版显示）。
  const debugSide = desk && !mobile && settings.debugSidePanel === true;
  const showSide = sideCamera || debugSide;
  const switching = view.phase === 'connecting' || view.phase === 'queued';
  // 工具调用中（查天气、搜索、找地点…）：状态显示「查询中」，优先于聆听 / 回答。
  const querying =
    live && view.timeline.some((item) => item.kind === 'tool' && (item.status === 'calling' || item.status === 'running'));
  const cardOnStage = fc && view.cardVisible && !(canCollapseCards && cardsCollapsed);
  // 手机版设计稿：卡片占着中间时底部不放动图，只在视频铺满（或对话记录盖住舞台）时放在按钮上方。
  const orbInBar = mobile ? videoFull : videoFull || cardOnStage;
  const callStatus = view.paused
    ? t('已暂停')
    : view.muted
      ? t('麦克风已静音')
      : querying
        ? t('查询中')
        : view.phase === 'speaking'
        ? t('回答中')
        : view.phase === 'listening'
          ? t('聆听中')
          : phaseLabel(view.phase);
  // 手机版开着「卡片制作」时，屏幕中间状态下面的副标题：聆听中 → 请描述生成卡片需求；查询中 → 正在生成卡片。
  const cardHint =
    !mobile || !toggles?.tools || view.paused || view.muted
      ? ''
      : querying
        ? t('正在生成卡片')
        : view.phase === 'listening'
          ? t('请描述生成卡片需求')
          : '';
  const orbSrc = !live
    ? orbIdle
    : querying
      ? orbQuerying
      : view.phase === 'speaking'
        ? orbSpeaking
        : orbListening;
  const stateOrb = (small = false) => (
    <img
      className={`state-orb ${small ? 'small' : ''}`}
      src={orbSrc}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
  const micUsable = active && (settings.inputMode === 'live' || (!fc && settings.fileAudioMode !== 'file'));
  const toolsIcon = <Wrench size={mobile ? 22 : 20} />;
  const captionsIcon = <CcIcon size={24} />;
  const callButton = (
    key: string,
    label: string,
    icon: ReactNode,
    onClick: () => void,
    { on = false, disabled = false, title = label, className = '' } = {},
  ) => (
    <button
      key={key}
      type="button"
      className={`call-button cb-${key} ${on ? 'on' : ''} ${className}`}
      aria-pressed={className.includes('exit') ? undefined : on}
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="call-icon">{icon}</span>
      <span className="call-label">{label}</span>
    </button>
  );
  const toolsControl = (disabled: boolean) => {
    if (!fcAllowed || !toggles || !onToggles) return null;
    const toolsButton = callButton('tools', t('卡片制作'), toolsIcon, () => onToggles({ ...toggles, tools: !toggles.tools }), {
      on: toggles.tools,
      disabled,
      title: `${t('卡片制作')}${t('：')}${toggles.tools ? t('已开启，点击关闭') : t('已关闭，点击开启')}`,
    });
    // 手机版不用「收起 / 展开卡片」箭头：直接放按钮，按钮栏的排序和等分才对得上
    if (!canCollapseCards || mobile) return toolsButton;

    const label = cardsCollapsed ? t('展开工具卡片') : t('收起工具卡片');
    return (
      <div className="call-tools">
        {toolsButton}
        <button
          type="button"
          className="call-source call-card-toggle"
          aria-label={label}
          title={label}
          aria-controls={cardAreaId}
          aria-expanded={!cardsCollapsed}
          onClick={() => setCardsCollapsed((collapsed) => !collapsed)}
        >
          <ChevronDown size={12} />
        </button>
      </div>
    );
  };
  const videoControl = toggles && onToggles && (
      <div className="call-video" ref={sourceMenuRef}>
        {callButton(
          'video',
          mobile && toggles.camera ? t('关闭视频') : t('视频'),
          mobile ? <Video size={22} /> : toggles.camera ? <Video size={18} /> : <VideoOff size={18} />,
          () => void toggleVideo(),
          {
            on: toggles.camera,
            disabled: switching,
            title: `${videoSource === 'screen' ? t('屏幕') : t('摄像头')}${t('：')}${toggles.camera ? t('已开启，点击关闭') : t('已关闭，点击开启')}`,
          },
        )}
        {((settings.inputMode === 'live' && onVideoSource && screenShareSupported() && !mobile) || (mobile && toggles.camera)) && (
          <button
            type="button"
            className="call-source"
            aria-label={t('选择画面来源')}
            title={t('选择画面来源')}
            aria-expanded={sourceMenu}
            disabled={(!mobile && live) || negotiatingSlices}
            onClick={() => setSourceMenu(!sourceMenu)}
          >
            <ChevronDown size={12} />
          </button>
        )}
        {sourceMenu && mobile && (
          <div className="source-menu" role="menu">
            <button
              role="menuitem"
              onClick={() => {
                setSourceMenu(false);
                setMobileVideoFull(!videoFull);
              }}
            >
              {videoFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              <span>{videoFull ? t('退出全屏') : t('全屏')}</span>
            </button>
          </div>
        )}
        {sourceMenu && !mobile && (
          <div className="source-menu" role="menu">
            {(
              [
                ['camera', t('摄像头'), Camera],
                ['screen', t('共享屏幕'), Monitor],
              ] as const
            ).map(([source, text, SourceIcon]) => (
              <button
                key={source}
                role="menuitemradio"
                aria-checked={videoSource === source}
                className={videoSource === source ? 'selected' : ''}
                onClick={() => void pickSource(source)}
              >
                <SourceIcon size={15} />
                <span>{text}</span>
              </button>
            ))}
            {videoFull && (
              <>
                <div className="source-menu-divider" role="separator" />
                <button role="menuitem" onClick={toggleStageFullscreen}>
                  {stageFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span>{stageFullscreen ? t('退出全屏') : t('全屏')}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
  );
  const callBar = toggles && onToggles && (
    <div className={`call-bar ${videoFull && !recordOpen ? 'over-video' : ''}`} role="toolbar" aria-label={t('对话控制')}>
      {toolsControl(switching)}
      {callButton('captions', t('字幕'), captionsIcon, () => setCaptions(!captions), {
        on: captions,
        title: captions ? t('隐藏字幕') : t('显示字幕'),
      })}
      {(orbInBar || recordOpen) && (
        <div className="call-orb" role="status">
          {stateOrb(true)}
          <span>{callStatus}</span>
        </div>
      )}
      {/* 电脑版先隐藏底部「退出」：会话区左上角已有红色挂断按钮，功能重复（代码保留，去掉 mobile && 即恢复）；手机版没有挂断按钮，照常显示 */}
      {mobile && callButton('exit', t('退出'), <X size={mobile ? 22 : 18} />, () => controller.stop(), {
        className: 'exit',
        title: t('结束对话'),
      })}
      {videoControl}
      {callButton('mic', t('麦克风'), view.muted ? <MicOff size={mobile ? 22 : 18} /> : <Mic size={mobile ? 22 : 18} />, () => {
        // 对话中开关麦克风，也记成下次开始时的默认
        setStartMuted(!view.muted);
        controller.mute();
      }, {
        on: !view.muted,
        disabled: !micUsable,
        title: view.muted ? t('打开麦克风（继续录入我的声音）') : t('闭麦（不录入我的声音，会话不结束）'),
      })}
    </div>
  );
  // 电脑版「灵感画板」「说话人识别」「外部事件」对话中：底部只有麦克风 · 聆听中 / 回答中的动图 · 结束对话；右边对话记录（说话人识别以外左边另有 Unit 刻度）。
  const galleryCall = !main && !mobile && ['board', 'rejection', 'standalone'].includes(definition.id) && (live || hasChat);
  const galleryCallBar = (
    <div className="call-bar gallery-call-bar" role="toolbar" aria-label={t('对话控制')}>
      {callButton('mic', t('麦克风'), view.muted ? <MicOff size={20} /> : <Mic size={20} />, () => controller.mute(), {
        on: !view.muted,
        disabled: !micUsable,
        title: view.muted ? t('打开麦克风（继续录入我的声音）') : t('闭麦（不录入我的声音，会话不结束）'),
      })}
      <div className="call-orb" role="status">
        {stateOrb(true)}
        <span>{callStatus}</span>
      </div>
      {callButton('exit', t('退出'), <X size={20} />, () => controller.stop(), {
        className: 'exit',
        title: t('结束对话'),
      })}
    </div>
  );
  // 还没开始对话时，「开始对话」下面的一排模式按钮：卡片制作、字幕、视频、麦克风（没有退出）。
  // 卡片制作 / 视频直接切到对应模式；字幕 / 麦克风记下来，开始对话时按选中的状态进入。
  const setupBar = toggles && onToggles && (
    <div className="call-bar setup-bar" role="toolbar" aria-label={t('对话模式')}>
      {toolsControl(switching || view.configLoading)}
      {callButton('captions', t('字幕'), captionsIcon, () => setCaptions(!captions), {
        on: captions,
        title: captions ? t('隐藏字幕') : t('显示字幕'),
      })}
      {videoControl}
      {callButton('mic', t('麦克风'), startMuted ? <MicOff size={mobile ? 22 : 18} /> : <Mic size={mobile ? 22 : 18} />, () => setStartMuted(!startMuted), {
        on: !startMuted,
        title: startMuted ? t('开始时打开麦克风') : t('开始时关闭麦克风（进入对话后再打开）'),
      })}
    </div>
  );
  const deskSubtitles = live && captions && !recordOpen && (
    <CallSubtitles
      timeline={view.timeline}
      expanded={captionsOpen}
      onToggle={() => setCaptionsOpen(!captionsOpen)}
      overVideo={videoFull}
      mobile={mobile}
    />
  );
  const callTimer = live && view.startedAt ? (
    <div className="call-timer" role="status">
      <span className="call-timer-dot" />
      <span className="call-timer-label">{t('通话时长')}</span>
      <time>{duration}</time>
      <button
        type="button"
        className="call-timer-hangup"
        onClick={() => controller.stop()}
        aria-label={t('挂断通话')}
        title={t('挂断通话')}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67a.996.996 0 0 1 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85a.994.994 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
        </svg>
      </button>
    </div>
  ) : null;
  // 手机版摄像头小窗：手指按住拖动，限制在舞台范围内；从按钮上按下不拖（照常点按钮）。
  const [camOffset, setCamOffset] = useState({ x: 0, y: 0 });
  const camDrag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const camDragHandlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if ((event.target as HTMLElement).closest('button')) return;
      camDrag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: camOffset.x, oy: camOffset.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const drag = camDrag.current;
      const box = event.currentTarget;
      const stage = box.offsetParent as HTMLElement | null;
      if (!drag || drag.id !== event.pointerId || !stage) return;
      const rect = box.getBoundingClientRect();
      const area = stage.getBoundingClientRect();
      // 去掉当前偏移，得到原始位置，再把新偏移夹在舞台四边以内
      const left = rect.left - camOffset.x;
      const top = rect.top - camOffset.y;
      const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
      setCamOffset({
        x: clamp(drag.ox + event.clientX - drag.x, area.left - left, area.right - left - rect.width),
        y: clamp(drag.oy + event.clientY - drag.y, area.top - top, area.bottom - top - rect.height),
      });
    },
    onPointerUp: () => { camDrag.current = null; },
    onPointerCancel: () => { camDrag.current = null; },
  };
  const deskStage = (
    <div ref={deskStageRef} className={`main-stage desk-stage ${videoFull ? 'video-full' : ''} ${showSide ? 'with-side' : ''} ${recordOpen ? 'record-open' : ''} ${live ? 'is-live' : ''}`}>
      <section className="stage-left">
        {desk && !mobile && callTimer}
        {videoFull && <div className="stage-video">{videoPanel}</div>}
        {/* 手机版的「对话记录」放在顶部第二行（见 mobileToolbar） */}
        {/* 电脑版：这段会话里有对话内容（你说的话或 O5.5 的回答）时才显示，没有就不显示 */}
        {!mobile && hasChat && (
          <button
            type="button"
            className={`record-toggle ${recordOpen ? 'on' : ''}`}
            aria-pressed={recordOpen}
            onClick={() => setRecordOpen(!recordOpen)}
          >
            {recordOpen ? t('关闭对话记录') : t('对话记录')}
          </button>
        )}
        {/* 记录盖在卡片 / 视频上面；底下的卡片场景和摄像头仍然挂着，关掉记录就原样回来 */}
        {recordOpen && <ConversationRecord timeline={view.timeline} />}
        {/* 左边的 Unit 刻度：一个 Unit 一根横条，叠在会话区最上层（对话记录打开时也不被盖住） */}
        {/* Unit 刻度只在电脑版显示 */}
        {!mobile && <UnitRuler units={view.units} overVideo={videoFull && !recordOpen} />}
        <div className="stage-focus">
          {fc && (
            <div id={cardAreaId} className={`card-area ${cardOnStage ? '' : 'empty'}`}>
              <SceneHost
                definition={definition}
                controller={controller}
                settings={settings}
                visible
                onReady={() => setSceneReady(true)}
              />
            </div>
          )}
          {!cardOnStage && !videoFull && (
            <div className="stage-orb desk-orb">
              {stateOrb()}
              <h1 className={live ? 'live' : ''}>{live ? callStatus : mainIdleTitle()}</h1>
              {!live && <p>{mainIdleHint()}</p>}
              {/* 手机版开着卡片制作：聆听中 / 查询中下面加一行副标题，告诉用户现在该做什么 */}
              {live && cardHint && <p className="call-hint">{cardHint}</p>}
            </div>
          )}
        </div>
        {/* 手机版开着卡片制作时，折叠的字幕放进按钮栏、悬浮盖在卡片上，卡片区高度不变 */}
        {mobile && !(fc && !captionsOpen) && deskSubtitles}
        <div className="stage-dock">
          {/* 电脑版：字幕挂在按钮栏上方、悬浮盖在内容上；显示 / 隐藏、折叠 / 展开都不挤动上面的内容 */}
          {(!mobile || (fc && !captionsOpen)) && deskSubtitles}
          {live ? (
            callBar
          ) : (
            <div className="desk-setup">
              <button
                className="desk-start-button"
                onClick={() => void start()}
                disabled={view.configLoading || view.recordingPending || (!live && videoStartBlocked) || (fc && !sceneReady)}
              >
                {t('开始对话')}
              </button>
              {setupBar}
            </div>
          )}
        </div>
      </section>
      {showSide && (
        <aside
          ref={sideCameraBox}
          className={`stage-side ${sideCamera ? 'with-camera' : ''} ${debugSide ? '' : 'video-only'} ${mobile && sideCamera && camLarge ? 'cam-large' : ''}`}
          style={
            mobile && sideCamera
              ? camLarge
                ? { ...camLargeBox }
                : { transform: `translate(${camOffset.x}px, ${camOffset.y}px)`, touchAction: 'none' }
              : undefined
          }
          {...(mobile && sideCamera && !camLarge ? camDragHandlers : {})}
        >
          {sideCamera && <div className="side-camera">{videoPanel}</div>}
          {debugSide && sideFeed}
        </aside>
      )}
    </div>
  );
  const cadenceBoard = settings.sessionCadenceBoard !== false && (live || view.cadence.length > 0) && (
    <SessionCadenceBoard
      events={view.cadence}
      active={live}
      compact
      compactScale={settings.sessionCadenceScale}
    />
  );
  return (
    <div className={`experience ${developer ? 'with-developer' : ''}`}>
      <main
        className={`workspace ${fc ? 'fc-workspace' : ''} ${main ? 'main-workspace' : 'gallery-workspace'} ${desk ? 'desk-workspace' : ''} ${desk && mobile ? 'mobile-desk' : ''} ${!main && !mobile ? 'gallery-desk' : ''}`}
        id="experience-panel"
      >
        {desk && mobile ? (
          // 手机版主入口：标志、中/EN、高级选项在页面最上面（App 里）；这一行左边 Gallery，对话中右边「对话记录」。
          <header className="workspace-header mobile-desk-toolbar">
            {onHistory && (
              <button
                type="button"
                className="mobile-history"
                aria-label={t('会话记录')}
                title={t('会话记录')}
                aria-haspopup="dialog"
                onClick={onHistory}
              >
                <PanelLeft size={20} />
              </button>
            )}
            {onGallery && (
              <button type="button" className="mobile-pill" onClick={onGallery} title={t('看看更多玩法')}>
                <LayoutGrid size={17} />
                <span>Gallery</span>
              </button>
            )}
            {/* 对话中、或结束后还有这段会话的内容时都显示（结束后也能回看对话记录） */}
            {(live || recordOpen || view.timeline.length > 0) && (
              <button
                type="button"
                className={`mobile-pill record ${recordOpen ? 'on' : ''}`}
                aria-pressed={recordOpen}
                onClick={() => setRecordOpen(!recordOpen)}
              >
                <MessageSquareText size={17} />
                <span>{recordOpen ? t('关闭对话记录') : t('对话记录')}</span>
              </button>
            )}
            {cadenceBoard}
          </header>
        ) : !mobile ? (
          <DeskHeader
            onGallery={main ? onGallery : onHome}
            galleryActive={!main}
            openHelp={openHelp}
            developer={developer}
            onDeveloper={() => setDeveloper(!developer)}
            onLang={onLang}
            cadenceBoard={cadenceBoard}
          />
        ) : (
          <header className="workspace-header">
            <div className="breadcrumb">
              {onBack && (
                <button className="back-button" onClick={onBack}>
                  <ArrowLeft size={15} />
                  {t('返回')}
                </button>
              )}
              {main && onGallery ? (
                <button className="gallery-title" onClick={onGallery} title={t('看看更多玩法')}>
                  <LayoutGrid size={16} />
                  <span>Agent Gallery</span>
                  <ChevronRight size={14} className="gallery-title-arrow" />
                </button>
              ) : (
                <strong>{heading}</strong>
              )}
            </div>
            <div className="workspace-actions">
              {cadenceBoard}
              <NetworkStatus
                url={settings.speedProbeUrl}
                surface={mobile ? 'mobile' : 'desktop'}
              />
              <LangSwitch onChange={onLang} />
              <button className="developer-toggle" onClick={() => setDeveloper(true)} aria-label={t('输入与文件')}>
                <span>{t('输入与文件')}</span>
              </button>
              <button className="developer-toggle" aria-label={t('使用说明')} onClick={openHelp}>
                <CircleHelp size={18} />
                <span>{t('使用说明')}</span>
              </button>
              <button
                className={`developer-toggle ${developer ? 'pressed' : ''}`}
                onClick={() => setDeveloper(!developer)}
                aria-expanded={developer}
                aria-label={t('高级选项')}
                title={t('高级选项')}
              >
                <DesignIcon name="settings" size={18} />
                <span>{t('高级选项')}</span>
              </button>
            </div>
          </header>
        )}
        <div className="workspace-content">
          <div className="view-heading">
            {/* 电脑版 Gallery 体验页：「返回」放在「准备就绪」前面（顶栏和主入口同一条，不再放返回） */}
            {!main && !mobile && onBack && !(galleryCall && live) && (
              <button type="button" className="back-button view-back" onClick={onBack}>
                <ArrowLeft size={15} />
                {t('返回')}
              </button>
            )}
            {!main && (
              <span className="mode-pill">
                <definition.icon size={13} />
                {fc ? t('实时 Agent') : wantsVideo ? t('实时视觉') : t('实时语音')}
              </span>
            )}
            {!(desk && !mobile) && (
              <div className={`connection-status ${active ? 'is-live' : ''}`}>
                <span className="status-dot" />
                {phaseLabel(view.phase)}
                {live && view.startedAt && (
                  <time>{duration}</time>
                )}
              </div>
            )}
            {/* 「检测到音频间隔」等播放 / 回复状态已挪到高级选项顶部的「本次会话信息」里。
            {active && health && (
              <span
                className={`session-health session-health-${health.level}`}
                title={health.detail}
                role="status"
              >
                {health.text}
              </span>
            )}
            */}
            {/* 会话 ID、Trace ID 已挪到高级选项顶部的「本次会话信息」里。
            {(view.sessionId || view.traceId) && (
              <span className="session-identifiers">
                {view.sessionId && (
                  <span className="session-id" title={t('会话 ID')}>
                    {t('会话 ID')}: <code>{view.sessionId}</code>
                  </span>
                )}
                {view.traceId && (
                    <span className="session-id" title="Trace ID">
                    Trace ID: <code>{view.traceId}</code>
                  </span>
                )}
              </span>
            )}
            */}
          </div>
          <EndpointNotice
            settings={settings}
            controller={controller}
            openSettings={() => setDeveloper(true)}
          />
          {view.error && (
            <div className="error-banner" role="alert">
              <span>{view.error}</span>
              <IconButton label={t('关闭提示')} onClick={() => controller.dismissError()}>
                <X size={15} />
              </IconButton>
            </div>
          )}
          {!main && view.sceneNotice && (
            <div className="error-banner scene-notice" role="alert">
              <span>{view.sceneNotice}</span>
              <IconButton label={t('关闭提示')} onClick={() => controller.dismissSceneNotice()}>
                <X size={15} />
              </IconButton>
            </div>
          )}
          {desk ? (
            deskStage
          ) : main ? (
            <div className="main-stage">
              {/* 左侧：没有卡片时是会随声音起伏的球，出了卡片就换成卡片；按钮在它正下方 */}
              <section className="stage-left">
                <div className="stage-focus">
                  {fc && (
                    <div className={`card-area ${view.cardVisible ? '' : 'empty'}`}>
                      <SceneHost
                        definition={definition}
                        controller={controller}
                        settings={settings}
                        visible
                        onReady={() => setSceneReady(true)}
                      />
                    </div>
                  )}
                  {!(fc && view.cardVisible) && (
                    <div className="stage-orb">
                      <Orb active={active && !view.paused} level={view.muted ? 0 : view.micLevel} />
                      <h1>{live ? statusText : main ? mainIdleTitle() : t(definition.title)}</h1>
                      <p>
                        {live
                          ? view.phase === 'speaking'
                            ? t('你可以随时开口打断')
                            : view.phase === 'connecting'
                              ? t('请稍等，马上就好')
                              : view.phase === 'queued'
                                ? t('前面有人在用，请稍等一下')
                                : t('我在听，说说看吧')
                          : main
                            ? mainIdleHint()
                            : t(definition.description)}
                      </p>
                    </div>
                  )}
                </div>
                <div className="stage-dock">{dock}</div>
              </section>
              {/* 右侧：一块独立的面板，开摄像头时上面是画面，下面是对话 */}
              <aside className={`stage-side ${wantsVideo ? 'with-camera' : ''}`}>
                {wantsVideo && <div className="side-camera">{videoPanel}</div>}
                {sideFeed}
              </aside>
            </div>
          ) : (
            <GalleryStage
              definition={definition}
              settings={settings}
              controller={controller}
              view={view}
              live={live}
              dock={galleryCall && live ? galleryCallBar : dock}
              composer={eventComposer || undefined}
              videoPanel={wantsVideo ? videoPanel : undefined}
              call={galleryCall}
              onReady={() => setSceneReady(true)}
            />
          )}
        </div>
      </main>
      {sliceWarning && (
        <Dialog title={t('切片数与画面分辨率')} onClose={() => setSliceWarning('')}>
          <p>{sliceWarning}</p>
          <button className="primary-button" onClick={() => setSliceWarning('')}>{t('确认')}</button>
        </Dialog>
      )}
      {developer && (
        <DeveloperPanel
          settings={settings}
          onSettings={onSettings}
          controller={controller}
          view={view}
          onClose={() => setDeveloper(false)}
          mobile={mobile}
          captureSize={captureSize}
          sliceSize={validateSlices ? sliceSize : null}
          capturePending={capturePending || (liveVideo && !previewReady && !live)}
          negotiatingSlices={negotiatingSlices}
          onChooseVideoSlices={validateSlices && liveVideo && previewReady ? chooseVideoSlices : undefined}
          plainPrompts={plainPrompts}
          currentMode={currentMode}
          presetCatalog={presetCatalog}
          settingsPresetId={settingsPresetId}
          onSettingsPresetIdChange={onSettingsPresetIdChange}
          onApplySettingsPreset={onApplySettingsPreset}
        />
      )}
    </div>
  );
}
