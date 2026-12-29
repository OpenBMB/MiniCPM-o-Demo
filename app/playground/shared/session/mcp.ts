import { applicationUrl } from './urls';

type Tool = { name: string; description: string; parameters: Record<string, unknown> };
export type McpSetting = {
  id: string;
  label: string;
  url: string;
  enabled: boolean;
  managed?: boolean;
  tools: Tool[];
};

export const mcpEnabled = import.meta.env.VITE_MCP_ENABLED === '1';

type McpRoutes = { configId: string; remoteName: string; definition: { type: 'function'; function: Tool } };

async function request<T>(path = '', init?: RequestInit): Promise<T> {
  const response = await fetch(applicationUrl('', '/api/demos/_mcp' + path), {
    ...init, cache: 'no-store', signal: init?.signal ?? AbortSignal.timeout(35000),
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body)
    throw new Error(typeof body?.detail === 'string' ? body.detail : `MCP 请求失败（HTTP ${response.status}）`);
  return body;
}

type Catalog = { endpoints: string[]; settings: McpSetting[] };
function catalogPath(presetIds: string[], path = '') {
  const params = new URLSearchParams();
  for (const id of presetIds) params.append('preset', id);
  return params.size ? `${path}?${params}` : path;
}

export const mcpSettings = (presetIds: string[]) => request<Catalog>(catalogPath(presetIds));
export const addMcp = (presetIds: string[], label: string, url: string, key: string) =>
  request<Catalog>(catalogPath(presetIds), { method: 'POST', body: JSON.stringify({ label, url, key }) });
export const toggleMcp = (presetIds: string[], id: string, enabled: boolean) =>
  request<Catalog>(catalogPath(presetIds, `/${id}`), { method: 'PATCH', body: JSON.stringify({ enabled }) });
export const removeMcp = (presetIds: string[], id: string) =>
  request<Catalog>(catalogPath(presetIds, `/${id}`), { method: 'DELETE' });

export async function mcpToolRoutes(reserved: ReadonlySet<string>, presetIds: string[] = []) {
  const routes = new Map<string, McpRoutes>();
  if (!mcpEnabled) return routes;
  const { settings } = await mcpSettings(presetIds);
  for (const config of settings.filter((item) => item.enabled)) {
    for (const [index, tool] of config.tools.entries()) {
      const slug = tool.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 42);
      const base = `mcp_${config.id.slice(0, 10)}_${index}_${slug}`;
      let name = base;
      for (let suffix = 1; reserved.has(name) || routes.has(name); suffix++) name = `${base}_${suffix}`;
      routes.set(name, {
        configId: config.id, remoteName: tool.name,
        definition: { type: 'function', function: { ...tool, name } },
      });
    }
  }
  return routes;
}

export function callMcpTool(route: McpRoutes, rawArguments: unknown) {
  const args = typeof rawArguments === 'string' ? JSON.parse(rawArguments) : rawArguments;
  return request<{ content: string; isError: boolean }>(`/${route.configId}/call`, {
    method: 'POST', body: JSON.stringify({ name: route.remoteName, arguments: args ?? {} }),
  });
}
