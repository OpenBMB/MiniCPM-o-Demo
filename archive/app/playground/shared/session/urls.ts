import { t } from '../i18n';
import { publicPath } from '../base-path';
const randomId = () =>
  crypto.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
const pageSessionId = `p_${randomId()}`;
export interface ClientIdentity {
  clientId: string;
  pageSessionId: string;
}

export function clientIdentity(url: URL, surface = 'desktop'): ClientIdentity {
  let id = '';
  try {
    id = localStorage.getItem('minicpmo_client_id') || `c_${randomId()}`;
    localStorage.setItem('minicpmo_client_id', id);
  } catch {
    id = `c_tmp_${pageSessionId}`;
  }
  url.searchParams.set('client_id', id);
  url.searchParams.set('page_session_id', pageSessionId);
  url.searchParams.set('page_route', location.pathname + location.hash);
  url.searchParams.set('client_surface', surface);
  return { clientId: id, pageSessionId };
}
export interface ApiTarget {
  base: string;
  endpoint: string | null;
  query?: string;
}
// 两种地址都接受：服务地址（https://host:port）和端点地址（https://host:port/e/<端点名>，
// 也可直接粘贴 wss://…/e/<端点名>/v1/realtime?mode=audio 这样的完整连接地址）。
export function apiTarget(value: string): ApiTarget {
  if (!value.trim()) throw new Error(t('请填写 API 地址。'));
  const text = value.trim();
  const url = new URL(text.replace(/^ws(s?):\/\//, 'http$1://'), location.origin);
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error(t('API 地址需要使用 HTTP 或 HTTPS。'));
  if (url.username || url.password || url.hash)
    throw new Error(t('请填写服务的 API 地址，不包含凭证或页面锚点。'));
  // Preserve routing query parameters in pasted HTTP/WS endpoint addresses.
  // Credentials belong in the masked, runtime-only field, never in saved URLs.
  for (const key of ['token', 'api_key', 'key', 'access_token', 'reconnect_token'])
    if (url.searchParams.has(key)) throw new Error(t('请将 Key 填在独立的 Key 输入框中，不要放在 API 地址里。'));
  const query = url.search;
  url.search = '';
  const match = url.pathname.match(/\/(?:e|m)\/([^/]+)/);
  if (match) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(match[1]))
      throw new Error(t('端点名只能用小写字母、数字和短横线。'));
    url.pathname = url.pathname.slice(0, (match.index ?? 0) + match[0].length);
    return { base: url.toString().replace(/\/$/, ''), endpoint: match[1], query };
  }
  if (/\/v1\/.+/.test(url.pathname)) {
    // 完整连接地址只剩 /v1/realtime 一种合法写法，其余（含模型名）视为填错。
    if (!/\/v1\/realtime\/?$/.test(url.pathname))
      throw new Error(t('请填写 API 地址，不要带 /v1/ 后面的路径。'));
  }
  url.pathname = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/v1\/realtime$/, '')
    .replace(/\/v1$/, '');
  return { base: url.toString().replace(/\/$/, ''), endpoint: null, query };
}
export function apiBase(value: string) {
  const target = apiTarget(value);
  return target.base + (target.query || '');
}
function credentialMatches(base: string, apiKeyBase = '') {
  if (!apiKeyBase) return true;
  try {
    return apiBase(base) === apiKeyBase;
  } catch {
    return false;
  }
}
export function modelAuthHeaders(
  apiKey = '',
  apiKeyBase = '',
  base = '',
): Record<string, string> {
  const key = apiKey.trim();
  if (!key || !credentialMatches(base, apiKeyBase)) return {};
  return { Authorization: `Bearer ${key}` };
}
export function realtimeProtocols(
  apiKey = '',
  apiKeyBase = '',
  base = '',
): string[] {
  const key = apiKey.trim();
  if (!key || !credentialMatches(base, apiKeyBase)) return [];
  return ['map.realtime', `map-api-key.${key}`];
}
// Public URL modes are audio/omni; only public query parameters are kept.
export function realtimeUrl(
  base: string,
  modelId: string,
  mode: string,
) {
  const target = apiTarget(base);
  const query = new URLSearchParams(target.query);
  if (!['audio', 'omni'].includes(mode))
    throw new Error(t('输入模式只支持 audio 或 omni。'));
  if (!modelId) throw new Error(t('请选择模型。'));
  const root = target.base;
  const url = new URL(`${root}/v1/realtime`);
  url.protocol = url.protocol.replace('http', 'ws');
  url.searchParams.set('model', modelId);
  url.searchParams.set('mode', mode);
  const refAudioLang = query.get('ref_audio_lang');
  if (refAudioLang === 'zh' || refAudioLang === 'en')
    url.searchParams.set('ref_audio_lang', refAudioLang);
  return url.toString();
}
export function applicationUrl(base: string, path: string) {
  if (base && !/^https?:\/\//.test(base))
    throw new Error(t('工具服务地址需要以 http:// 或 https:// 开头。'));
  const resolved = !base && path.startsWith('/') ? publicPath(path) : path;
  return `${base.replace(/\/$/, '')}/${resolved.replace(/^\//, '')}`;
}
export async function readJson(
  url: string,
  signal?: AbortSignal,
  headers?: Record<string, string>,
) {
  const request = new AbortController();
  const cancel = () => request.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => request.abort(new Error(t('服务响应超时，请稍后重试。'))), 20000);
  try {
    const response = await fetch(url, {
      signal: request.signal,
      cache: 'no-store',
      ...(headers ? { headers } : {}),
    });
    if (response.headers.get('content-type')?.includes('text/html'))
      throw new Error(t('服务返回了网页，暂时无法读取配置，请联系部署维护者检查服务。'));
    const body = await response.json().catch(() => null);
    if (!response.ok || !body)
      throw new Error(
        body?.detail || t('服务未就绪（HTTP {status}），请稍后重试。', { status: response.status }),
      );
    return body;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
