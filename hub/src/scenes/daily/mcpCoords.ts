/** 高德境内按 GCJ-02 转换，海外与模型、卡片统一使用 WGS-84。 */
import { usesGcj02 } from './gcjArea';

const KRASOVSKY_A = 6378245.0;
const KRASOVSKY_EE = 0.006693421622965943;
const EARTH_RADIUS_M = 6371000.0;

/** WGS-84 经纬度点。 */
export interface WgsPoint {
  latitude: number;
  longitude: number;
}

/** 解析后的高德坐标（含高德原始坐标匹配键与转换后的 WGS-84 坐标）。 */
export interface ParsedAmapCoord extends WgsPoint {
  gcjLat: number;
  gcjLon: number;
  gcjKey: string;
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320.0 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

/**
 * 将高德 GCJ-02 经纬度转换为标准 WGS-84 经纬度。
 * @param latitude GCJ-02 纬度。
 * @param longitude GCJ-02 经度。
 * @returns WGS-84 坐标。
 */
export function gcj02ToWgs84(latitude: number, longitude: number): WgsPoint {
  if (!usesGcj02(latitude, longitude)) return { latitude, longitude };
  // 反推原坐标时使用同一个正向变换，避免同一位置在“附近”结果中产生虚假距离。
  const guess = { latitude, longitude };
  for (let i = 0; i < 4; i++) {
    const projected = wgs84ToGcj02(guess.latitude, guess.longitude);
    const dx = longitude - projected.longitude,
      dy = latitude - projected.latitude;
    if (Math.abs(dx) < 5e-7 && Math.abs(dy) < 5e-7) break;
    guess.latitude += dy;
    guess.longitude += dx;
  }
  return { latitude: Number(guess.latitude.toFixed(6)), longitude: Number(guess.longitude.toFixed(6)) };
}

/**
 * 将标准 WGS-84 经纬度转换为高德 GCJ-02 经纬度（用于在国内高德底图上精准贴合路网）。
 * @param latitude WGS-84 纬度。
 * @param longitude WGS-84 经度。
 * @returns GCJ-02 坐标；境外坐标保持不变。
 */
export function wgs84ToGcj02(latitude: number, longitude: number): WgsPoint {
  if (!usesGcj02(latitude, longitude)) return { latitude, longitude };
  let dLat = transformLat(longitude - 105.0, latitude - 35.0);
  let dLon = transformLon(longitude - 105.0, latitude - 35.0);
  const radLat = (latitude / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - KRASOVSKY_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((KRASOVSKY_A * (1 - KRASOVSKY_EE)) / (magic * sqrtMagic)) * Math.PI);
  dLon = (dLon * 180.0) / ((KRASOVSKY_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return {
    latitude: Number((latitude + dLat).toFixed(6)),
    longitude: Number((longitude + dLon).toFixed(6)),
  };
}

/**
 * 解析高德 `"lon,lat"` 字符串并转换为 WGS-84 坐标。
 * @param raw 原始 `"经度,纬度"` 字符串。
 * @returns 解析结果；格式非法或越界时返回 undefined。
 */
export function parseAmapLonLat(raw: unknown): ParsedAmapCoord | undefined {
  if (typeof raw !== 'string' || !raw.includes(',')) return undefined;
  const [lonText, latText] = raw.trim().split(',');
  const gcjLon = Number(lonText?.trim());
  const gcjLat = Number(latText?.trim());
  if (!Number.isFinite(gcjLat) || !Number.isFinite(gcjLon)) return undefined;
  if (Math.abs(gcjLat) > 90 || Math.abs(gcjLon) > 180) return undefined;
  const wgs = gcj02ToWgs84(gcjLat, gcjLon);
  return {
    ...wgs,
    gcjLat,
    gcjLon,
    gcjKey: `${gcjLon.toFixed(3)},${gcjLat.toFixed(3)}`,
  };
}

/**
 * 计算两点间球面距离（米），用于将路线起终点坐标反查匹配到已地理编码的地点名称。
 * @param lat1 起点纬度。
 * @param lon1 起点经度。
 * @param lat2 终点纬度。
 * @param lon2 终点经度。
 * @returns 距离（米）。
 */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lon2 - lon1);
  const a =
    Math.sin(dPhi / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLambda / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * 均匀抽稀路线折线点，保留首尾端点，保证地图渲染流畅。
 * @param path 原始路径点数组。
 * @param limit 最大保留点数。
 * @returns 抽稀后的路径点数组。
 */
export function simplifyRoutePath(path: readonly WgsPoint[], limit = 160): WgsPoint[] {
  if (path.length <= limit || limit < 2) return [...path];
  const step = path.length / (limit - 1);
  const sampled: WgsPoint[] = [];
  for (let index = 0; index < limit - 1; index += 1) {
    const point = path[Math.min(path.length - 1, Math.floor(index * step))];
    if (point) sampled.push(point);
  }
  const last = path[path.length - 1];
  if (last) sampled.push(last);
  return sampled;
}
