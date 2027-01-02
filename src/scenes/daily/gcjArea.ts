// 仅用于坐标转换范围的近似判断。Natural Earth 5.1.1 Admin 0 Countries 1:10m，
// CHN 外环，Douglas-Peucker 0.002° 抽稀，保留四位小数。海岸和边境附近为近似值。
// https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/
import rings from './gcjArea.json';

type Edge = [number, number, number, number];

// 路线折线可能有数千个点。按纬度分桶，射线只检查能与当前纬度相交的边。
function indexEdges() {
  const rows = new Map<number, Edge[]>();
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [x, y] = ring[i - 1];
      const [endX, endY] = ring[i];
      if (y === endY) continue;
      const edge: Edge = [x, y, endX, endY];
      const last = Math.floor(Math.max(y, endY) * 10);
      for (let row = Math.floor(Math.min(y, endY) * 10); row <= last; row++) {
        const edges = rows.get(row);
        if (edges) edges.push(edge);
        else rows.set(row, [edge]);
      }
    }
  }
  return rows;
}

let rows: ReturnType<typeof indexEdges> | undefined;

/** 按实际坐标判断，不依赖站点、语言或用户当前所在城市。 */
export function usesGcj02(latitude: number, longitude: number): boolean {
  if (latitude < 17 || latitude > 54 || longitude < 73 || longitude > 135.2) return false;
  rows ??= indexEdges();
  const row = Math.floor(latitude * 10);
  const edges = rows.get(row);

  let inside = false;
  for (const [x, y, endX, endY] of edges ?? []) {
    const above = y > latitude;
    if (above === endY > latitude) continue;
    if (longitude < x + ((latitude - y) * (endX - x)) / (endY - y)) inside = !inside;
  }
  if (inside) return true;
  // 海岸线数据会把填海区和近岸道路切到海里。仅在远离陆地边界及港澳的沿海
  // 区域容许约 2 km 误差，防止同一条街两侧使用不同坐标系。
  const coastal =
    (latitude > 17 && latitude < 21 && longitude > 108 && longitude < 112) ||
    (latitude >= 21 && latitude < 23 && longitude > 109 && longitude < 113.4) ||
    (latitude >= 23 && latitude < 40 && longitude > 115 && longitude < 124);
  if (!coastal) return false;
  for (let band = row - 1; band <= row + 1; band++) {
    for (const [x, y, endX, endY] of rows.get(band) ?? []) {
      const dx = endX - x;
      const dy = endY - y;
      const t = ((longitude - x) * dx + (latitude - y) * dy) / (dx * dx + dy * dy);
      const u = Math.min(1, Math.max(0, t));
      if (Math.hypot(longitude - x - dx * u, latitude - y - dy * u) < 0.02) return true;
    }
  }
  return false;
}
