import { publicPath } from '../shared/base-path';

/** Detect the device, so narrowing a desktop window never redirects it. */
export function isPhoneDevice() {
  const hints = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (hints.userAgentData?.mobile || /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(navigator.userAgent)) return true;
  return navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) <= 600;
}

export function mobileEntryUrl(): string | null {
  const current = new URL(location.href);
  if (current.searchParams.get('layout') === 'desktop' || !isPhoneDevice()) return null;
  const mobile = new URL(publicPath('/mobile/'), current);
  mobile.search = current.search;
  mobile.hash = current.hash;
  return mobile.href;
}
