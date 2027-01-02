import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

export const apiPrefix = '/api/demos/playground';
const defaultCatalog = fileURLToPath(new URL('./cases.json', import.meta.url));

type Environment = Record<string, string | undefined>;

/** Application configuration only; this service does not load models or proxy inference. */
export function applicationHandler(env: Environment = process.env) {
  const catalogPath = env.PLAYGROUND_CASES_FILE || defaultCatalog;
  async function catalog() {
    const data = JSON.parse(await readFile(catalogPath, 'utf8'));
    if (data.schema_version !== 1 || !data.cases) throw new Error('Invalid application catalog');
    return data;
  }
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (path !== apiPrefix && !path.startsWith(`${apiPrefix}/`)) return false;
    const json = (status: number, data: unknown) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      json(405, { detail: '此接口只提供应用配置。' });
      return true;
    }
    try {
      if (path === `${apiPrefix}/health`) {
        await catalog();
        json(200, { status: 'ok', service: 'playground-application' });
        return true;
      }
      const match = path.match(/^\/api\/demos\/playground\/cases\/([a-z-]+)\/defaults$/);
      const data = await catalog();
      const config = match && Object.hasOwn(data.cases, match[1]) ? data.cases[match[1]] : null;
      if (!config) {
        json(404, { detail: '没有找到对应的体验配置。' });
        return true;
      }
      json(200, {
        schema_version: data.schema_version,
        case_id: match![1],
        ...config,
        defaults: Object.fromEntries(
          Object.entries(config.settings_schema).map(([key, spec]: [string, any]) => [
            key,
            spec.default,
          ]),
        ),
      });
    } catch (error) {
      console.error('[playground application]', error instanceof Error ? error.message : error);
      json(503, { detail: 'Playground 应用配置不可用，请检查应用服务配置。' });
    }
    return true;
  };
}
