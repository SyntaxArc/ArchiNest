import { setTimeout as delay } from 'node:timers/promises';
import type { VaultSettings } from './vault.settings.js';

const RETRIED_STATUSES = [500, 502, 503, 504];
const BACKOFF_MS = 300;

export interface VaultRequest {
  method: 'GET' | 'POST';
  path: string;
  token?: string;
  body?: Record<string, string>;
}

function headersFor(settings: VaultSettings, request: VaultRequest): Record<string, string> {
  const headers: Record<string, string> = { 'x-vault-request': 'true' };
  if (request.token !== undefined) headers['x-vault-token'] = request.token;
  if (settings.namespace !== '') headers['x-vault-namespace'] = settings.namespace;
  if (request.body !== undefined) headers['content-type'] = 'application/json';
  return headers;
}

async function attempt(settings: VaultSettings, request: VaultRequest): Promise<unknown> {
  const response = await fetch(`${settings.address}/v1/${request.path}`, {
    method: request.method,
    headers: headersFor(settings, request),
    body: request.body === undefined ? null : JSON.stringify(request.body),
    redirect: 'error',
    signal: AbortSignal.timeout((settings.connectTimeout + settings.readTimeout) * 1000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new VaultStatusError(response.status);
  }
  return response.json();
}

export class VaultStatusError extends Error {
  constructor(readonly status: number) {
    super(`Vault answered with status ${status}`);
    this.name = 'VaultStatusError';
  }
}

export async function vaultRequest(settings: VaultSettings, request: VaultRequest): Promise<unknown> {
  const retries = request.method === 'GET' ? settings.maxRetries : 0;
  for (let failed = 0; ; failed += 1) {
    try {
      return await attempt(settings, request);
    } catch (error) {
      const retriable = !(error instanceof VaultStatusError) || RETRIED_STATUSES.includes(error.status);
      if (failed >= retries || !retriable) throw error;
      await delay(BACKOFF_MS * 2 ** failed);
    }
  }
}

export function encodePath(path: string): string {
  return path
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => encodeURIComponent(segment === '..' || segment === '.' ? '' : segment))
    .join('/');
}
