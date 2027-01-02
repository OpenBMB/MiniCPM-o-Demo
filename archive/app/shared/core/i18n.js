// 页面语言（中 / EN）。
//
// 用法：把界面上写死的中文原样包一层 t('中文')；中文模式原样返回，英文模式查 i18n-en.js 里的译文，
// 查不到就仍显示中文（这样漏译只是没翻，不会炸）。带变量的句子用 {name} 占位：t('会话 {n}', { n: 3 })。
// 不记住上次的选择：每次打开网页都是中文（网站还没有用户的概念）。

import { EN } from './i18n-en.js';

const LANGS = ['zh', 'en'];
let current = 'zh';
const listeners = new Set();

export function getLang() {
  return current;
}

export function setLang(next) {
  if (!LANGS.includes(next) || next === current) return;
  current = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
  for (const listener of listeners) listener(current);
}

export function subscribeLang(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 按当前语言取一句界面文字；vars 里的值替换文字中的 {name}。 */
export function t(text, vars) {
  let out = current === 'en' ? (EN[text] ?? text) : text;
  if (vars) for (const [key, value] of Object.entries(vars)) out = out.replaceAll(`{${key}}`, String(value));
  return out;
}
