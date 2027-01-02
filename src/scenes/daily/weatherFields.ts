import { type Data as Fields, str, list } from './data';

/** 过滤缺值占位符，保留真实的 0 和负数。 */
export function weatherText(value: unknown) {
  const text = str(value);
  return /^(?:null|undefined|nan|n\/a|unknown|无数据|暂无|未知|[-—]+)$/i.test(text) ? '' : text;
}

/** 天气查询结果均以摄氏度表示，空串不能转为零度。 */
export function weatherNumber(value: unknown) {
  const text = weatherText(value);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** 拒绝不存在的日期，避免 JS 自动把 2 月 30 日滚到下个月。 */
function weatherDate(value: unknown) {
  const text = str(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const stamp = Date.parse(text);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(text) ? text : '';
}

const directionsZh: Record<string, string> = {
  N: '北',
  NNE: '北偏东',
  NE: '东北',
  ENE: '东偏北',
  E: '东',
  ESE: '东偏南',
  SE: '东南',
  SSE: '南偏东',
  S: '南',
  SSW: '南偏西',
  SW: '西南',
  WSW: '西偏南',
  W: '西',
  WNW: '西偏北',
  NW: '西北',
  NNW: '北偏西',
};

// 使用查询地的日期划分今天和明天，避免跨时区时标签错位。
export function weatherCards(body: Fields, en: boolean) {
  const today = weatherDate(str(body.localtime).slice(0, 10));
  const labels = en ? ['Today', 'Tomorrow', 'Day after tomorrow'] : ['今天', '明天', '后天'];
  const dates = new Set<string>();
  const cards: Fields[] = [];
  for (const report of list(body.reports)) {
    const date = weatherDate(str(report.date).slice(0, 10));
    const temp = weatherNumber(report.temp);
    const high = weatherNumber(report.high);
    const low = weatherNumber(report.low);
    if (
      !weatherText(report.condition) ||
      (temp === undefined && high === undefined && low === undefined)
    )
      continue;
    if (temp === undefined && !date) continue;
    if (dates.has(date)) continue;
    dates.add(date);
    const offset = (Date.parse(date) - Date.parse(today)) / 86400000;
    const windZh = directionsZh[str(report.wind).toUpperCase()];
    cards.push({
      type: 'weather',
      city: body.city,
      title: temp === undefined ? [body.city, date].filter(Boolean).join(' · ') : undefined,
      unit: '°C',
      date: report.date,
      dateLabel: labels[offset] || date,
      condition: report.condition,
      temp,
      high,
      low,
      humidity: report.humidity,
      wind: !en && windZh ? windZh + '风' : report.wind,
      windKph: report.windKph,
      maxWindKph: report.maxWindKph,
    });
  }
  return cards.sort((a, b) => str(a.date).localeCompare(str(b.date)));
}
