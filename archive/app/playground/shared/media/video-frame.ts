import type { SessionSettings } from '../session/types';

export const DEFAULT_JPEG_QUALITY = 0.7;

export function encodeVideoFrame(
  canvas: HTMLCanvasElement,
  encoding: SessionSettings['videoFrameEncoding'],
  jpegQuality = DEFAULT_JPEG_QUALITY,
) {
  const dataUrl = encoding === 'png'
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', jpegQuality);
  return dataUrl.split(',')[1];
}
