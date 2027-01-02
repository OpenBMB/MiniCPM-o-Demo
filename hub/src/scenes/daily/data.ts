export type Data = Record<string, unknown>;
export const obj = (v: unknown): Data =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {};
export const list = (v: unknown): Data[] => (Array.isArray(v) ? v.map(obj) : []);
export const str = (v: unknown) =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
