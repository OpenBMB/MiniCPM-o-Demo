import { useEffect, useState } from 'react';
import { type VideoSize } from './video-slices';

export function useVideoFileSize(file: File | undefined) {
  const [metadata, setMetadata] = useState<{ file: File; size: VideoSize | null }>();
  useEffect(() => {
    if (!file) return;
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const { videoWidth: width, videoHeight: height } = video;
      setMetadata({ file, size: width && height ? { width, height } : null });
    };
    video.onerror = () => setMetadata({ file, size: null });
    video.src = url;
    return () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return file && metadata?.file === file ? metadata.size : undefined;
}
