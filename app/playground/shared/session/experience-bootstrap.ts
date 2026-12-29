import { apiBase } from './urls';
import { publicPath } from '../base-path';
import type { SessionSettings } from './types';
export interface BootstrapCredential { apiBase: string; apiKey: string }
export type ExperienceBootstrap = BootstrapCredential;
export async function loadExperienceBootstrap(): Promise<ExperienceBootstrap | null> {
  try {
    const response = await fetch(publicPath('/api/experience-bootstrap'), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const value = await response.json();
    if (typeof value.apiBase !== 'string' || typeof value.apiKey !== 'string' || !value.apiKey.trim()) return null;
    return { ...value, apiBase: apiBase(value.apiBase) };
  } catch { return null; }
}
export function withExperienceBootstrap(all: Record<string, SessionSettings>, value: ExperienceBootstrap | null) {
  if (!value) return all;
  return Object.fromEntries(Object.entries(all).map(([id, settings]) => {
    const next = { ...settings };
    if (!next.apiBase) next.apiBase = value.apiBase;
    if (next.apiKey === undefined && apiBase(next.apiBase) === value.apiBase) {
      next.apiKey = value.apiKey;
      next.apiKeyBase = value.apiBase;
    }
    return [id, next];
  }));
}
