// 材料问答与选择性回应预设。
// 这些预设都使用 think 前缀，正文取各 preset 首条记录。
import { buildPresetSetting } from '../../shared/core/quick-settings.js';
import {
  SYSTEM_PREFIX_EN_GENERAL,
  SYSTEM_PREFIX_ZH_THINK,
} from '../../shared/core/system-prefixes.js';

export const PRESET_ZH_THINK = 'zh_think';
export const PRESET_EN_GENERAL = 'en_general';
export const PRESET_ZH_DUPLEXCTL = 'zh_duplexctl_think';
export const PRESET_EN_DUPLEXCTL = 'en_duplexctl_think';

export const PRESET_OPTIONS = [
  { id: PRESET_ZH_THINK, label: '中文 · 材料问答 · think' },
  { id: PRESET_EN_GENERAL, label: 'English · material Q&A · think' },
  { id: PRESET_ZH_DUPLEXCTL, label: '中文 · 选择性回应 · think' },
  { id: PRESET_EN_DUPLEXCTL, label: 'English · selective response · think' },
];

/** 输入框的一键示例（只填进输入框，不自动发送）。 */
export const EXAMPLES_BY_LANGUAGE = {
  zh: ['[系统通知] 用户的快递已经送到门口了', '现在是下午三点半'],
  en: ["[NOTICE] The user's package has just been delivered.", 'It is now 3:30 PM.'],
};

export function presetLanguage(presetId) {
  return String(presetId || '').startsWith('en_') ? 'en' : 'zh';
}

export function buildStandaloneQuickSettings(defaults) {
  const settings = new Map();
  for (const { id } of PRESET_OPTIONS) {
    const preset = defaults?.standalone_presets?.[id];
    if (!preset || preset.error || !preset.system) continue;
    const language = presetLanguage(id);
    settings.set(id, buildPresetSetting(
      language === 'en' ? SYSTEM_PREFIX_EN_GENERAL : SYSTEM_PREFIX_ZH_THINK,
      preset.system.segments,
    ));
  }
  // 兼容旧会话 id：无 no-think 源时迁移到同语言的 think 预设。
  for (const [oldId, id] of [['zh_nothink', PRESET_ZH_THINK], ['en_nothink', PRESET_EN_GENERAL]]) {
    if (settings.has(id)) settings.set(oldId, structuredClone(settings.get(id)));
  }
  return settings;
}
