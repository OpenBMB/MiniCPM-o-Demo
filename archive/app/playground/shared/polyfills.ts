// 给内核较旧的手机浏览器（UC、部分国产浏览器内置的 Chromium 版本较老）补上页面用到的新接口。
// 浏览器自带时一律不覆盖；必须在页面其它代码之前加载（两个入口 main.tsx 的第一行）。

type Any = any;

// AbortSignal.timeout(ms)：Chrome 103+。
if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal as Any).timeout !== 'function') {
  (AbortSignal as Any).timeout = (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => {
      const reason = typeof DOMException === 'function'
        ? new DOMException('The operation timed out.', 'TimeoutError')
        : new Error('TimeoutError');
      controller.abort(reason);
    }, ms);
    return controller.signal;
  };
}

// AbortSignal.any([signals])：Chrome 116+。任一信号中止，结果就中止。
if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal as Any).any !== 'function') {
  (AbortSignal as Any).any = (signals: AbortSignal[]) => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort((signal as Any).reason);
        return controller.signal;
      }
    }
    for (const signal of signals) {
      signal.addEventListener('abort', () => controller.abort((signal as Any).reason), { once: true });
    }
    return controller.signal;
  };
}

// Object.hasOwn：Chrome 93+。
if (typeof (Object as Any).hasOwn !== 'function') {
  (Object as Any).hasOwn = (target: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(Object(target), key);
}

// Array/String.prototype.at：Chrome 92+。
const at = function (this: ArrayLike<unknown>, index: number) {
  const length = this.length;
  let i = Math.trunc(index) || 0;
  if (i < 0) i += length;
  return i < 0 || i >= length ? undefined : this[i];
};
for (const proto of [Array.prototype, String.prototype] as Any[]) {
  if (typeof proto.at !== 'function') {
    Object.defineProperty(proto, 'at', { value: at, writable: true, configurable: true });
  }
}

// String.prototype.replaceAll：Chrome 85+。
if (typeof (String.prototype as Any).replaceAll !== 'function') {
  Object.defineProperty(String.prototype, 'replaceAll', {
    value(this: string, search: string | RegExp, replacement: Any) {
      if (search instanceof RegExp) return this.replace(search, replacement);
      return this.split(search).join(typeof replacement === 'function' ? replacement(search) : replacement);
    },
    writable: true,
    configurable: true,
  });
}

// structuredClone：Chrome 98+。页面只用它复制 JSON 一类的普通数据（预设、提示词段落）。
if (typeof (globalThis as Any).structuredClone !== 'function') {
  const clone = (value: Any, seen: Map<Any, Any>): Any => {
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);
    if (value instanceof Date) return new Date(value.getTime());
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (value instanceof Map) {
      const out = new Map();
      seen.set(value, out);
      value.forEach((v, k) => out.set(clone(k, seen), clone(v, seen)));
      return out;
    }
    if (value instanceof Set) {
      const out = new Set();
      seen.set(value, out);
      value.forEach((v) => out.add(clone(v, seen)));
      return out;
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Blob) return (value as Any).slice(0);
    const out: Any = Array.isArray(value) ? [] : {};
    seen.set(value, out);
    for (const key of Object.keys(value)) out[key] = clone(value[key], seen);
    return out;
  };
  (globalThis as Any).structuredClone = (value: Any) => clone(value, new Map());
}

export {};
