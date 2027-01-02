import { useEffect, useRef, useState, type RefObject } from 'react';

import { quality } from './preferences';

function dimensions(width: number, exact = true) {
  const size = quality(width);
  const limit = (value: number) => (exact ? { exact: value } : { ideal: value, max: value });
  return { width: limit(size.width), height: limit(size.height) };
}

export function useCamera(video: RefObject<HTMLVideoElement | null>, en: boolean, width: number) {
  const [state, setState] = useState<'off' | 'opening' | 'on'>('off');
  const [changing, setChanging] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [error, setError] = useState('');
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);

  function close() {
    request.current++;
    setChanging(false);
    if (stream.current) {
      stream.current.getTracks().forEach((t) => t.stop());
      if (video.current?.srcObject === stream.current) video.current.srcObject = null;
      stream.current = null;
    }
    setInterrupted(false);
    setState('off');
    setError('');
  }

  async function open(front: boolean, target = width) {
    close();
    const version = request.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        en ? 'Use localhost or HTTPS to access the camera.' : '请在本机或 HTTPS 环境使用摄像头。',
      );
      return;
    }
    setState('opening');
    try {
      const capture = (exact: boolean) =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: front ? 'user' : 'environment' }, ...dimensions(target, exact) },
        });
      const media = await capture(true).catch((error) => {
        if (target === 640 || error.name !== 'OverconstrainedError' || request.current !== version)
          throw error;
        return capture(false);
      });
      // Permission may arrive after cancellation, navigation or a camera change.
      if (request.current !== version || !video.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const track = media.getVideoTracks()[0];
      track.onmute = track.onunmute = () => {
        if (request.current === version) setInterrupted(track.muted);
      };
      track.onended = () => {
        if (request.current !== version) return;
        close();
        setError(en ? 'Camera disconnected.' : '摄像头已断开。');
      };
      video.current.srcObject = media;
      await video.current.play();
      if (request.current === version) {
        setInterrupted(track.muted);
        setState('on');
        return true;
      }
    } catch (err) {
      if (request.current !== version) return;
      close();
      setError(
        (err as Error).name === 'NotAllowedError'
          ? en
            ? 'Allow camera access in your browser and try again.'
            : '请在浏览器中允许使用摄像头后重试。'
          : en
            ? 'Could not open the camera. Check your device.'
            : '无法打开摄像头，请检查设备是否可用。',
      );
    }
  }

  async function resize(target: number) {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return true;
    const version = request.current;
    setChanging(true);
    setError('');
    try {
      await track.applyConstraints(dimensions(target)).catch((error) => {
        if (target === 640 || error.name !== 'OverconstrainedError') throw error;
        return track.applyConstraints(dimensions(target, false));
      });
      return request.current === version;
    } catch {
      if (request.current === version)
        setError(en ? 'Camera could not switch resolution.' : '摄像头无法切换到所选分辨率。');
      return false;
    } finally {
      if (request.current === version) setChanging(false);
    }
  }
  useEffect(() => {
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);

  return {
    state,
    changing,
    resize,
    interrupted,
    on: state === 'on',
    pending: state === 'opening',
    error,
    open,
    close,
  };
}
