import { useSyncExternalStore } from 'react';
import { getLang, setLang, subscribeLang, t } from '../../shared/core/i18n.js';

export type Lang = 'zh' | 'en' | 'it';

/** 当前页面语言；切换时让组件重新渲染。 */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang as () => Lang, getLang as () => Lang);
}

export { getLang, setLang, t };
