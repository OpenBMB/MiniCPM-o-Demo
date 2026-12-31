import type { CaseId, SessionSettings } from './session/types';

export interface SettingsPreset {
  id: string;
  label: string;
  description?: string;
  language?: 'zh' | 'en' | 'it';
  toggles?: { tools?: boolean; camera?: boolean };
  casePresets?: Partial<Record<CaseId, string>>;
  settings: Partial<SessionSettings>;
}

export interface SettingsPresetCatalog {
  defaultPreset: string;
  /** Ignore persisted browser settings for this page load and seed the default preset once. */
  applyDefaultPresetOnce?: boolean;
  presets: SettingsPreset[];
}

function object(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Merge only declared JSON fields, including nested settings; arrays replace arrays. */
export function mergePresetFields<T>(current: T, patch: unknown): T {
  if (!object(patch)) return patch as T;
  const result: Record<string, unknown> = { ...(object(current) ? current : {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid preset field');
    result[key] = object(value) ? mergePresetFields(result[key], value) : value;
  }
  return result as T;
}

export function parseSettingsPreset(value: unknown): SettingsPreset {
  if (!object(value) || typeof value.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(value.id)
    || typeof value.label !== 'string' || !value.label.trim() || !object(value.settings)
    || (value.language !== undefined && !['zh', 'en', 'it'].includes(value.language)))
    throw new Error('Invalid settings preset');
  // Also reject unsafe object keys at nested levels before returning any configuration.
  mergePresetFields({}, value);
  if (value.casePresets !== undefined && (!object(value.casePresets)
    || Object.values(value.casePresets).some((id) => typeof id !== 'string')))
    throw new Error('Invalid conversation presets');
  if (value.toggles !== undefined && (!object(value.toggles)
    || Object.entries(value.toggles).some(([key, flag]) => !['tools', 'camera'].includes(key) || typeof flag !== 'boolean')))
    throw new Error('Invalid preset toggles');
  const settings = value.settings;
  if (settings.webRtc !== undefined && typeof settings.webRtc !== 'boolean')
    throw new Error('Invalid WebRTC setting');
  if (settings.lockVideoResolution !== undefined && typeof settings.lockVideoResolution !== 'boolean')
    throw new Error('Invalid capture resolution lock');
  if (settings.videoFrameEncoding !== undefined && !['jpeg', 'png'].includes(settings.videoFrameEncoding))
    throw new Error('Invalid video frame encoding');
  if (settings.jpegQuality !== undefined && (
    typeof settings.jpegQuality !== 'number' || !Number.isFinite(settings.jpegQuality)
    || settings.jpegQuality < 0 || settings.jpegQuality > 1
  )) throw new Error('Invalid JPEG quality');
  if (settings.mcpPresetIds !== undefined && (!Array.isArray(settings.mcpPresetIds)
    || settings.mcpPresetIds.some((id: unknown) => typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id))
    || new Set(settings.mcpPresetIds).size !== settings.mcpPresetIds.length))
    throw new Error('Invalid MCP presets');
  for (const key of ['apiBase', 'modelId', 'apiKey', 'apiKeyBase'] as const)
    if (settings[key] !== undefined && typeof settings[key] !== 'string')
      throw new Error('Invalid connection setting');
  return value as unknown as SettingsPreset;
}
