import { useEffect, useState } from 'react';

export const qualities = [
  { width: 640, height: 480, slices: 2, en: 'Standard', zh: '普通' },
  { width: 1280, height: 720, slices: 4, en: 'HD', zh: '高清' },
] as const;

export function quality(width: number) {
  return qualities.find((q) => q.width === width) ?? qualities[0];
}

const vision = { cameraWidth: 640, screenWidth: 640, jpeg: 0.7, slices: 2, adaptive: false };
type Vision = typeof vision;
const shared = {
  mic: '',
  speaker: '',
  captions: true,
  developer: false,
  buffer: true,
  delay: 200,
  earcons: true,
  fileAudio: 'file' as 'file' | 'mic' | 'mixed',
  padBefore: 0,
  padAfter: 2,
  fileVolume: 30,
  frameOffset: 0.5,
  frontMirror: true,
  rearMirror: false,
};
export type Preferences = typeof shared & Vision;
export const initial = { shared, tools: vision, plain: vision };
const key = 'duflex.media.v2';

function load() {
  try {
    const saved = localStorage.getItem(key);
    const stored = JSON.parse(saved ?? localStorage.getItem('duflex.media.v1') ?? '{}');
    const media = saved ? stored.shared : stored;
    const number = (value: number | undefined, min: number, max: number, fallback: number) =>
      typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
        ? value
        : fallback;
    function profile(data: Partial<Vision> = {}): Vision {
      // v1 saved all defaults on every edit. Migrate the old default screen size and JPEG percentage.
      return {
        cameraWidth: quality(data.cameraWidth ?? 640).width,
        screenWidth: saved ? quality(data.screenWidth ?? 640).width : 640,
        jpeg: number(
          saved ? data.jpeg : data.jpeg === 88 || !data.jpeg ? 0.7 : data.jpeg / 100,
          0.05,
          1,
          vision.jpeg,
        ),
        slices: Math.round(number(data.slices, 1, 4, vision.slices)),
        adaptive: data.adaptive === true,
      };
    }
    return {
      shared: {
        mic: typeof media.mic === 'string' ? media.mic : '',
        speaker: typeof media.speaker === 'string' ? media.speaker : '',
        captions: media.captions !== false,
        developer: media.developer === true,
        earcons: media.earcons !== false,
        buffer: saved || media.delay !== 300 ? media.buffer !== false : true,
        delay: !saved && media.delay === 300 ? 200 : number(media.delay, 50, 3000, 200),
        fileAudio: media.fileAudio === 'mic' || media.fileAudio === 'mixed' ? media.fileAudio : 'file',
        padBefore: number(media.padBefore, 0, 30, 0),
        padAfter: number(media.padAfter, 0, 30, 2),
        fileVolume: number(media.fileVolume, 0, 100, 30),
        frameOffset: number(media.frameOffset, 0, 1, 0.5),
        frontMirror: media.frontMirror !== false,
        rearMirror: media.rearMirror === true,
      },
      tools: profile(saved ? stored.tools : stored),
      plain: profile(saved ? stored.plain : stored),
    };
  } catch {
    return initial;
  }
}

export function updateVision(
  current: Vision,
  change: Partial<Vision>,
  screen: boolean,
  locked: boolean,
) {
  const next = { ...current, ...change };
  const width = screen ? change.screenWidth : change.cameraWidth;
  if (locked) return { ...next, slices: current.slices, adaptive: current.adaptive };
  if (width !== undefined && change.slices === undefined) next.slices = quality(width).slices;
  return next;
}

// Non-daily scenes keep their own per-page settings. Only device choices,
// captions and developer mode follow the user across scenes.
const scenes = new Map<string, typeof initial>();
function sharedFields({ mic, speaker, captions, developer }: typeof shared) {
  return { mic, speaker, captions, developer };
}
export function usePreferences(scene: string) {
  const daily = scene === 'daily';
  const [state, set] = useState<typeof initial>(() => {
    const loaded = load();
    if (!daily) {
      const local = scenes.get(scene) ?? initial;
      return { ...local, shared: { ...local.shared, ...sharedFields(loaded.shared) } };
    }
    const camera = (v: Vision) => ({ ...v, slices: quality(v.cameraWidth).slices });
    return { ...loaded, tools: camera(loaded.tools), plain: camera(loaded.plain) };
  });
  useEffect(() => {
    if (!daily) scenes.set(scene, state);
    const saved = daily ? state : load();
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ ...saved, shared: { ...saved.shared, ...sharedFields(state.shared) } }),
      );
    } catch {
      /* Private browsing */
    }
  }, [state, scene, daily]);
  function read(tools: boolean): Preferences {
    return { ...state.shared, ...(tools ? state.tools : state.plain) };
  }
  function patch(change: Partial<Preferences>, tools = true, screen = false, locked = false) {
    const profile = tools ? 'tools' : 'plain';
    set((old) => {
      const common = { ...old.shared };
      const visual: Partial<Vision> = {};
      for (const [name, value] of Object.entries(change)) {
        if (name in vision) Object.assign(visual, { [name]: value });
        else Object.assign(common, { [name]: value });
      }
      return { ...old, shared: common, [profile]: updateVision(old[profile], visual, screen, locked) };
    });
  }
  function sync(screen: boolean, tools: boolean) {
    const target = (v: Vision) => ({
      ...v,
      slices: quality(screen ? v.screenWidth : v.cameraWidth).slices,
    });
    const profile = tools ? 'tools' : 'plain';
    set((old) => ({ ...old, [profile]: target(old[profile]) }));
  }
  return {
    read,
    patch,
    sync,
    reset: () =>
      set((old) => ({
        ...initial,
        shared: {
          ...shared,
          ...(daily ? { developer: old.shared.developer } : sharedFields(old.shared)),
        },
      })),
  };
}
