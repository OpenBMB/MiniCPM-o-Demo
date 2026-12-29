// Headers and content share native scrolling (and its momentum). CSS proximity
// snapping supplies a gentle resting point exactly below the two headers.
export function installHeaderAutoHide(root: HTMLElement) {
  const page = root.querySelector<HTMLElement>('.mobile-page-scroll')!;
  let content: Element | null = null;
  const show = () => page.scrollTo({ top: 0, behavior: 'instant' });
  const bind = () => {
    const next = page.querySelector('.workspace-content, .gallery-content');
    if (content === next) return;
    content = next;
    show();
  };
  const changes = new MutationObserver(bind);
  changes.observe(page, { childList: true, subtree: true });
  bind();
  window.addEventListener('hashchange', show);
  return () => { changes.disconnect(); window.removeEventListener('hashchange', show); };
}
