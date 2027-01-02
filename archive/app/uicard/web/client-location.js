import { t } from '../../shared/core/i18n.js';
/**
 * The user's real position for get_client_location, fetched once on page load.
 *
 * Fetching it lazily, when the model calls the tool, would stall the call on a
 * permission prompt and a multi-second GPS fix mid-conversation. Instead the
 * page asks as soon as it opens and the tool call reads whatever is ready.
 *
 * Two sources, both through the AMap JS API (the browser-side key the map card
 * already uses):
 *
 * - AMap.Geolocation wraps the browser's own geolocation and returns GCJ-02
 *   coordinates plus an address. Precise, but needs the user's consent, and
 *   desktop Chrome in mainland China often cannot get a fix at all.
 * - AMap.CitySearch looks the city up from the browser's IP. City-level only,
 *   but needs no consent. It has to run in the browser: the scene service sits
 *   behind a proxy and never sees the user's real IP.
 *
 * Both start at once; a precise fix wins over the city whenever it arrives.
 * Coordinates stay GCJ-02 here and are converted to WGS-84 on the server,
 * next to the other coordinate conversions.
 */

const GEOLOCATION_TIMEOUT_MS = 10000;

export class ClientLocation {
  constructor({ onChange } = {}) {
    this.onChange = onChange || (() => {});
    this.precise = null;
    this.city = null;
    this.pending = null;
    this.error = '';
  }

  /** Best position known so far, or null. Precise beats city-level. */
  get best() {
    return this.precise || this.city;
  }

  /** Start both lookups. A call while one is still running is a no-op. */
  start(amapConfig) {
    if (this.pending) return this.pending;
    this.error = '';
    this.pending = loadAmap(amapConfig)
      .then((AMap) => Promise.all([this.#locate(AMap), this.#lookupCity(AMap)]))
      .catch((err) => {
        this.error = String(err?.message || err);
      })
      .finally(() => {
        this.pending = null;
        this.onChange(this);
      });
    this.onChange(this);
    return this.pending;
  }

  /**
   * What to hand the tool: the best position, waiting at most `waitMs` for a
   * lookup still in flight. Null means "nothing yet" — the server then falls
   * back to the deployment's fixed position.
   */
  async snapshot(waitMs = 3000) {
    if (this.pending && !this.precise) {
      await Promise.race([this.pending, new Promise((resolve) => setTimeout(resolve, waitMs))]);
    }
    return this.best;
  }

  #locate(AMap) {
    return new Promise((resolve) => {
      const geolocation = new AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: GEOLOCATION_TIMEOUT_MS,
        needAddress: true,
        // City fallback comes from CitySearch, which runs in parallel.
        getCityWhenFail: false,
      });
      geolocation.getCurrentPosition((status, result) => {
        const position = result?.position;
        if (status === 'complete' && position) {
          const address = result.addressComponent || {};
          this.precise = {
            source: 'browser',
            coord_system: 'gcj02',
            latitude: position.lat,
            longitude: position.lng,
            accuracy: Math.round(Number(result.accuracy) || 0) || null,
            // 直辖市的 city 是空的，省份才是「北京市」。
            city: textOf(address.city) || textOf(address.province),
            address: textOf(result.formattedAddress),
          };
        } else {
          this.error = textOf(result?.message) || textOf(result?.info) || t('精确定位失败');
        }
        this.onChange(this);
        resolve();
      });
    });
  }

  #lookupCity(AMap) {
    return new Promise((resolve) => {
      new AMap.CitySearch().getLocalCity((status, result) => {
        const box = parseRectangle(result?.rectangle);
        const city = textOf(result?.city) || textOf(result?.province);
        if (status === 'complete' && box && city) {
          this.city = {
            source: 'ip',
            coord_system: 'gcj02',
            latitude: box.latitude,
            longitude: box.longitude,
            accuracy: box.radius,
            city,
            address: '',
          };
          this.onChange(this);
        }
        resolve();
      });
    });
  }
}

/** One line for the status panel. */
export function describeLocation(location) {
  const best = location?.best;
  if (location?.pending && !best) return t('位置：获取中…');
  if (!best) {
    const reason = location?.error ? `（${location.error}）` : '';
    return t('位置：没拿到{reason}，工具会返回默认的北京海淀', { reason });
  }
  if (best.source === 'browser') {
    const accuracy = best.accuracy ? t(' · 精度约 {n} 米', { n: best.accuracy }) : '';
    return t('位置：{place}{accuracy}', { place: best.address || best.city, accuracy });
  }
  const waiting = location.pending ? t('，还在等精确定位') : '';
  return t('位置：{city}（只按 IP 定到城市{waiting}）', { city: best.city, waiting });
}

let amapPromise = null;

function loadAmap(config) {
  if (window.AMap?.Geolocation) return Promise.resolve(window.AMap);
  if (amapPromise) return amapPromise;
  const key = String(config?.amap_js_api_key || '').trim();
  if (!key) return Promise.reject(new Error(t('部署没有配高德浏览器端 key')));
  const securityCode = String(config?.amap_js_security_code || '').trim();
  const serviceHost = String(config?.amap_js_service_host || '').trim();
  window._AMapSecurityConfig = serviceHost ? { serviceHost } : { securityJsCode: securityCode };
  amapPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`
      + '&plugin=AMap.Geolocation,AMap.CitySearch';
    script.onload = () => (window.AMap ? resolve(window.AMap) : reject(new Error(t('高德脚本没有加载出 AMap'))));
    script.onerror = () => reject(new Error(t('高德脚本加载失败')));
    document.head.appendChild(script);
  }).catch((err) => {
    amapPromise = null;
    throw err;
  });
  return amapPromise;
}

/** Centre and rough radius (metres) of an AMap rectangle "lng,lat;lng,lat". */
function parseRectangle(raw) {
  const corners = String(raw || '').split(';').map((pair) => pair.split(',').map(Number));
  if (corners.length !== 2 || corners.some((c) => c.length !== 2 || c.some((v) => !Number.isFinite(v)))) {
    return null;
  }
  const [[lng1, lat1], [lng2, lat2]] = corners;
  const latitude = (lat1 + lat2) / 2;
  const longitude = (lng1 + lng2) / 2;
  const metresPerDegree = 111320;
  const dy = (lat2 - lat1) / 2 * metresPerDegree;
  const dx = (lng2 - lng1) / 2 * metresPerDegree * Math.cos(latitude * Math.PI / 180);
  return { latitude, longitude, radius: Math.round(Math.hypot(dx, dy)) };
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** 整个页面共用一份：每次建会话都会重建场景，定位结果不能跟着丢。 */
export const sharedClientLocation = new ClientLocation();
