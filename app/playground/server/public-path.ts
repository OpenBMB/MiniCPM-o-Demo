/** Add the externally mounted Demo prefix to links emitted by the app server. */
export function publicPath(path: string, base = process.env.PLAYGROUND_PUBLIC_BASE_PATH) {
  if (/^(?:[a-z]+:)?\/\//i.test(path)) return path;
  const value = path.startsWith('/') ? path : `/${path}`;
  const prefix = String(base || '/').trim();
  const normalized = prefix.replace(/^\/+|\/+$/g, '');
  if (!normalized || normalized === '.') return value;
  return `/${normalized}${value}`;
}
