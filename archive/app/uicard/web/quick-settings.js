// uicard 的 preset：system 取自场景预设（后端 defaults 给出任务正文与工具），
// 这里在最前拼上统一前缀：中文使用 no-think + 填充句，英文使用英文 no-think + 填充句。
// 英文 preset 的正文和工具说明由场景服务提供英文版本。

import { buildPrependedSetting } from '../../shared/core/quick-settings.js';
import { SYSTEM_PREFIX_EN_NO_THINK, SYSTEM_PREFIX_ZH_NO_THINK } from '../../shared/core/system-prefixes.js';
import { getLang } from '../../shared/core/i18n.js';

export const PRESET_UICARD = 'uicard';
export const PRESET_UICARD_EN = 'uicard_en';

export const PRESET_OPTIONS = [
  { id: PRESET_UICARD, label: 'UI Card' },
  { id: PRESET_UICARD_EN, label: 'UI Card · English' },
];

const PRESET_PREFIX = {
  [PRESET_UICARD]: SYSTEM_PREFIX_ZH_NO_THINK,
  [PRESET_UICARD_EN]: SYSTEM_PREFIX_EN_NO_THINK,
};

/** 当前页面语言对应的默认 preset。 */
export function defaultPresetId() {
  return getLang() === 'en' ? PRESET_UICARD_EN : PRESET_UICARD;
}

function presetSource(defaults, presetId) {
  const preset = defaults?.uicard_presets?.[presetId];
  if (!preset || preset.error || !preset.system) return null;
  return preset;
}

export function buildUiCardQuickSettings(defaults) {
  const settings = new Map();
  for (const { id } of PRESET_OPTIONS) {
    const preset = presetSource(defaults, id);
    if (!preset) continue;
    settings.set(id, buildPrependedSetting(
      PRESET_PREFIX[id],
      preset.system.segments,
    ));
  }
  return settings;
}

/** 当前 preset 的工具：顺序与描述都是 preset 约定，原样取自预设。 */
export function presetTools(defaults, presetId) {
  const preset = presetSource(defaults, presetId) || presetSource(defaults, defaultPresetId()) || presetSource(defaults, PRESET_UICARD);
  return JSON.parse(JSON.stringify(preset?.system?.tools || []));
}

export function presetDataId(defaults, presetId) {
  return presetSource(defaults, presetId)?.data_id || '';
}

export function unavailablePresets(defaults) {
  return PRESET_OPTIONS
    .map(({ id }) => [id, defaults?.uicard_presets?.[id]])
    .filter(([, preset]) => !preset || preset.error)
    .map(([id, preset]) => ({ id, error: preset?.error || 'defaults 里没有该 preset' }));
}
