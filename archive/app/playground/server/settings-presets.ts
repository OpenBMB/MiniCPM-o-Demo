import { readdir, readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSettingsPreset } from '../shared/settings-presets.ts';

export async function readSettingsPresets(env: Record<string, string | undefined>) {
  const directory = env.PLAYGROUND_SETTINGS_PRESETS_DIR
    || fileURLToPath(new URL('./settings-presets/', import.meta.url));
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter((file) => file.isFile() && file.name.endsWith('.json')).map((file) => file.name).sort();
  return Promise.all(files.map(async (file) =>
    parseSettingsPreset(JSON.parse(await readFile(resolve(directory, file), 'utf8')))));
}

export function settingsPresetsHandler(env: Record<string, string | undefined> = process.env) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    if (new URL(req.url || '/', 'http://localhost').pathname !== '/api/settings-presets') return false;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.writeHead(405); res.end('{}'); return true;
    }
    try {
      const presets = await readSettingsPresets(env);
      if (!presets.length || new Set(presets.map((p) => p.id)).size !== presets.length)
        throw new Error('Empty or duplicate presets');
      const defaultPreset = env.PLAYGROUND_DEFAULT_PRESET || presets[0].id;
      if (!presets.some((preset) => preset.id === defaultPreset)) throw new Error('Unknown default preset');
      const applyDefaultPresetOnce = ['1', 'true', 'yes'].includes(
        String(env.PLAYGROUND_APPLY_DEFAULT_PRESET_ONCE || '').toLowerCase(),
      );
      res.writeHead(200); res.end(JSON.stringify({ defaultPreset, applyDefaultPresetOnce, presets }));
    } catch {
      res.writeHead(503);
      res.end(JSON.stringify({ detail: '配置预设加载失败，请检查 preset JSON 和默认 preset ID。' }));
    }
    return true;
  };
}
