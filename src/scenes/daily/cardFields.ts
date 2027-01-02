import { obj as asObject } from './data';

/** 读取场景服务不同版本的字段别名，保留合法的数值 0。 */
export function cardText(source: unknown, ...keys: string[]): string {
  if (typeof source === 'string' || typeof source === 'number') return String(source).trim();
  const object = asObject(source);
  for (const key of keys) {
    const value = object[key];
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** 统一列表、选项和多项统计的结构化条目。 */
export function cardItems(source: Record<string, unknown>, ...keys: string[]): unknown[] {
  for (const key of keys) {
    const value = source[key];
    if (Array.isArray(value) && value.length) return value.slice(0, 100);
    if (key === 'lines' && typeof value === 'string' && value.trim()) return [value];
  }
  return [];
}

/** 用内容和同内容出现次数生成展示键，允许保留工具结果中的重复项。 */
export function keyedCardItems<T>(items: T[], identify: (item: T) => string = JSON.stringify) {
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const identity = identify(item) ?? '';
    const count = occurrences.get(identity) ?? 0;
    occurrences.set(identity, count + 1);
    return { item, key: `${identity}\u0000${count}` };
  });
}

/** 为重复出现的同类标签补充递增序号（如「公共交通 1 / 公共交通 2」），唯一标签保持原样。 */
export function disambiguateLabels(
  labels: readonly string[],
  format: (label: string, index: number) => string = (label, index) => `${label} ${index}`,
): string[] {
  const totals = new Map<string, number>();
  for (const label of labels) totals.set(label, (totals.get(label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return labels.map((label) => {
    if ((totals.get(label) ?? 0) <= 1) return label;
    const seq = (seen.get(label) ?? 0) + 1;
    seen.set(label, seq);
    return format(label, seq);
  });
}

/** 只允许无嵌入凭据的 HTTP 链接，拒绝脚本与 data URI。 */
export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}
