import type { SessionSettings } from './types';
import { MINICPM_MODEL_ID } from './options';
import { apiBase } from './urls';

/** Keep credentials scoped to the normalized API address they were entered for. */
export function connectionPatch(s: SessionSettings, patch: Partial<SessionSettings>): Partial<SessionSettings> {
  let next = {
    apiBase: s.apiBase,
    modelId: MINICPM_MODEL_ID,
    apiKey: s.apiKey,
    apiKeyBase: s.apiKeyBase,
  };
  if (patch.apiBase !== undefined && patch.apiBase !== next.apiBase) {
    let same = false;
    try { same = apiBase(patch.apiBase) === apiBase(next.apiBase); } catch { /* incomplete input */ }
    next = {
      ...next,
      apiBase: patch.apiBase,
      ...(same ? {} : { apiKey: '', apiKeyBase: undefined }),
    };
  }
  if (patch.apiKey !== undefined) {
    let keyBase = '';
    try { keyBase = apiBase(next.apiBase); } catch { /* incomplete API address */ }
    next = {
      ...next,
      apiKey: patch.apiKey,
      apiKeyBase: keyBase || undefined,
    };
  }
  return next;
}
