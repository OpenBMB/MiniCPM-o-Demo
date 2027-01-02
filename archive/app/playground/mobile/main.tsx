import '../shared/polyfills';
import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { App } from '../app/App';
import { installHeaderAutoHide } from './navigation';
import { installAudioUnlock } from '../shared/media/audio-unlock';

installAudioUnlock();
import '../app/styles.css';
import './styles.css';

function resizeViewport() {
  document.documentElement.style.setProperty('--mobile-height', `${window.visualViewport?.height || window.innerHeight}px`);
}
window.visualViewport?.addEventListener('resize', resizeViewport);
window.addEventListener('resize', resizeViewport);
resizeViewport();

function MobileApp() {
  useEffect(() => {
    let dispose: (() => void) | undefined;
    const bind = () => {
      const root = document.querySelector<HTMLElement>('.mobile-playground');
      if (root && !dispose) dispose = installHeaderAutoHide(root);
    };
    const changes = new MutationObserver(bind);
    changes.observe(document.getElementById('root')!, { childList: true, subtree: true });
    bind();
    return () => { changes.disconnect(); dispose?.(); };
  }, []);
  useEffect(() => {
    let dock: HTMLElement | null = null;
    const measure = () => {
      const root = document.querySelector<HTMLElement>('.mobile-playground');
      if (root) root.style.setProperty('--mobile-dock-height', `${dock?.getBoundingClientRect().height || 0}px`);
    };
    const resize = new ResizeObserver(measure);
    const bind = () => {
      const current = document.querySelector<HTMLElement>('.mobile-playground .stage-dock, .mobile-playground .interaction-dock');
      if (current !== dock) { resize.disconnect(); dock = current; if (dock) resize.observe(dock); }
      measure();
    };
    const changes = new MutationObserver(() => { if (!dock?.isConnected) bind(); });
    changes.observe(document.getElementById('root')!, { childList: true, subtree: true });
    bind();
    return () => { resize.disconnect(); changes.disconnect(); };
  }, []);
  useEffect(() => {
    // 纯视频通话（画面铺满）时：像视频网站全屏播放一样，请求浏览器全屏，藏起地址栏和底部导航栏（安卓 Chrome 等支持；
    // iPhone 的 Safari 不支持网页全屏，要从「添加到主屏幕」的图标打开才没有浏览器栏）。状态栏颜色同时换成深色。
    const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const lightTheme = theme?.content || '#f6f8fb';
    const videoFull = () => Boolean(document.querySelector('.mobile-playground .desk-stage.video-full:not(.record-open)'));
    let wasFull = false;
    // 用户自己退出了全屏（返回手势等），这次视频模式里就不再自动进入，直到下次重新进入视频模式
    let declined = false;
    const sync = () => {
      const full = videoFull();
      if (full !== wasFull) {
        wasFull = full;
        declined = false;
        if (theme) theme.content = full ? '#0b1220' : lightTheme;
        if (!full && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      }
    };
    const enter = () => {
      // 点击后 React 才切到铺满模式，稍等再判断；点击带来的用户手势在几秒内仍然有效
      window.setTimeout(() => {
        sync();
        if (!videoFull() || declined || document.fullscreenElement || !document.fullscreenEnabled) return;
        void document.documentElement
          .requestFullscreen({ navigationUI: 'hide' })
          // 全屏后锁定竖屏：安卓只在画面允许旋转时才显示右下角的「旋转屏幕」悬浮按钮，锁定后就不出现了
          .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('portrait'))
          .catch(() => {});
      }, 60);
    };
    const onFullscreenChange = () => { if (!document.fullscreenElement && videoFull()) declined = true; };
    const changes = new MutationObserver(sync);
    changes.observe(document.getElementById('root')!, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('click', enter);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    sync();
    return () => {
      changes.disconnect();
      document.removeEventListener('click', enter);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, []);
  return <App mobile />;
}

createRoot(document.getElementById('root')!).render(<MobileApp />);
