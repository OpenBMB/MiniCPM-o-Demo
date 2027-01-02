import { publicPath } from '../base-path';
import { mergePresetFields, parseSettingsPreset, type SettingsPreset, type SettingsPresetCatalog } from '../settings-presets';
import { connectionPatch } from './connections';
import type { CaseId, SessionSettings } from './types';
import { t } from '../i18n';

export async function loadSettingsPresets(): Promise<SettingsPresetCatalog> {
  const response = await fetch(publicPath('/api/settings-presets'), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  const value = await response.json();
  if (!response.ok || !Array.isArray(value.presets))
    throw new Error(value?.detail || t('配置预设加载失败。'));
  const presets = value.presets.map(parseSettingsPreset);
  if (!presets.some((preset: SettingsPreset) => preset.id === value.defaultPreset))
    throw new Error(t('没有找到默认配置预设。'));
  return {
    defaultPreset: value.defaultPreset,
    applyDefaultPresetOnce: value.applyDefaultPresetOnce === true,
    presets,
  };
}

/** Apply a partial preset without resetting unrelated settings. */
export function applySettingsPreset(s: SessionSettings, id: CaseId, preset: SettingsPreset): SessionSettings {
  const fields = preset.settings;
  const result = mergePresetFields(s, { ...fields, mcpPresetIds: fields.mcpPresetIds ?? [] });
  const connectionFields = ['apiBase', 'modelId', 'apiKey'].filter((key) => Object.hasOwn(fields, key));
  if (connectionFields.length)
    Object.assign(result, connectionPatch(s, Object.fromEntries(connectionFields.map((key) => [key, (fields as any)[key]]))));
  const conversationPreset = preset.casePresets?.[id];
  if (conversationPreset !== undefined) {
    Object.assign(result, { preset: conversationPreset, configReady: false,
      segmentsJson: '', toolsJson: '' });
  }
  result.userOverrides = [...new Set([
    ...(s.userOverrides || []).filter((key) => conversationPreset === undefined || !['preset', 'systemPrompt'].includes(key)),
    ...Object.keys(fields) as (keyof SessionSettings)[],
  ])];
  return result;
}
