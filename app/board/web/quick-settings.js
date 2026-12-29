// 统一前缀与任务正文。
import { buildPresetSetting } from '../../shared/core/quick-settings.js';
import { SYSTEM_PREFIX_ZH_THINK } from '../../shared/core/system-prefixes.js';

export const QUICK_SETTING_LATEST_MVP_ZH = 'latest_mvp_zh';
export const PRESET_OPTIONS = [
  { id: QUICK_SETTING_LATEST_MVP_ZH, label: '中文 · think' },
];

export function buildBoardQuickSettings(defaultSystem) {
  const setting = buildPresetSetting(SYSTEM_PREFIX_ZH_THINK, defaultSystem?.segments);
  return new Map([[QUICK_SETTING_LATEST_MVP_ZH, structuredClone(setting)]]);
}
