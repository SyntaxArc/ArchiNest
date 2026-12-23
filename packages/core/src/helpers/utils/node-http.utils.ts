import type * as Http from 'node:http';
import type * as Https from 'node:https';

export interface NodeHttpModules {
  http: typeof Http;
  https: typeof Https;
}

export async function loadNodeHttp(): Promise<NodeHttpModules> {
  const [http, https] = await Promise.all([import('node:http'), import('node:https')]);
  return { http: http.default, https: https.default };
}
