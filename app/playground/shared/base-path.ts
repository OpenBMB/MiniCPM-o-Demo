/**
 * Build/runtime paths served by the Demo app itself.
 *
 * Vite replaces BASE_URL at build time.  A deployment mounted at
 * `/demo1/` must build with `VITE_PUBLIC_BASE_PATH=/demo1/`; the default
 * keeps the existing root deployment behavior.
 */
export function publicPath(path: string) {
  if (/^(?:[a-z]+:)?\/\//i.test(path)) return path;
  const value = path.startsWith('/') ? path : `/${path}`;
  const viteEnv = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const base = String(viteEnv?.BASE_URL || '/');
  if (base === '/' || base === './') return value;
  const prefix = base.replace(/\/$/, '');
  if (value === prefix || value.startsWith(`${prefix}/`)) return value;
  return `${prefix}${value}`;
}
