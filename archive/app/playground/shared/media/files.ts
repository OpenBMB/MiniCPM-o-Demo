import type { ContentPart } from '../session/types';
import { t } from '../i18n';

export function base64(buffer: ArrayBufferLike) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
export async function audioPcm(file: Blob): Promise<string> {
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(await file.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
    const source = offline.createBufferSource();
    source.buffer = audio;
    source.connect(offline.destination);
    source.start();
    const output = await offline.startRendering();
    return base64(output.getChannelData(0).buffer);
  } finally {
    await ctx.close();
  }
}
export async function contentFiles(files: File[]): Promise<ContentPart[]> {
  return Promise.all(
    files.map(async (file) => {
      const type = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('audio/')
          ? 'audio'
          : file.type.startsWith('video/')
            ? 'video'
            : null;
      if (!type) throw new Error(t('暂不支持 {name} 的文件类型。', { name: file.name }));
      return {
        type,
        data: type === 'audio' ? await audioPcm(file) : base64(await file.arrayBuffer()),
        name: file.name,
        ...(type === 'video' || type === 'audio'
          ? { duration: await mediaDuration(file, type) }
          : {}),
      };
    }),
  );
}
async function mediaDuration(file: File, type: 'video' | 'audio'): Promise<number> {
  const element = document.createElement(type);
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(t('读取媒体时长超时。'))), 15000);
      element.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve(Number.isFinite(element.duration) ? element.duration : 0);
      };
      element.onerror = () => {
        clearTimeout(timer);
        reject(new Error(t('无法读取媒体文件。')));
      };
      element.preload = 'metadata';
      element.src = url;
    });
  } finally {
    element.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
