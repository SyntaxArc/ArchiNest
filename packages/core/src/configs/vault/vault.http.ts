import { readFile } from 'node:fs/promises';
import type * as Http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { loadNodeHttp } from '../../helpers/utils/node-http.utils.js';
import type { NodeHttpModules } from '../../helpers/utils/node-http.utils.js';
import type { VaultConfigSection } from '../sections/vault.section.js';
import { VaultRequestError, VaultStatusError } from './vault.failures.js';

const RETRIED_STATUSES = [500, 502, 503, 504];
const BACKOFF_MS = 300;

export interface VaultHttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  token?: string;
  body?: Readonly<Record<string, unknown>>;
}

async function pemFile(path: string): Promise<Buffer | undefined> {
  return path === '' ? undefined : readFile(path);
}

export class VaultTransport {
  private constructor(
    private readonly config: VaultConfigSection,
    private readonly base: URL,
    private readonly agent: Http.Agent,
    private readonly modules: NodeHttpModules,
  ) {}

  static async create(config: VaultConfigSection): Promise<VaultTransport> {
    const modules = await loadNodeHttp();
    const { http, https } = modules;
    const base = new URL(config.ADDR.replace(/\/+$/, ''));
    if (base.protocol === 'http:') return new VaultTransport(config, base, new http.Agent({ keepAlive: true }), modules);
    const agent = new https.Agent({
      keepAlive: true,
      rejectUnauthorized: config.TLS.VERIFY_SSL || config.TLS.CA_CERT_PATH !== '',
      ca: await pemFile(config.TLS.CA_CERT_PATH),
      cert: await pemFile(config.TLS.CLIENT_CERT_PATH),
      key: await pemFile(config.TLS.CLIENT_KEY_PATH),
    });
    return new VaultTransport(config, base, agent, modules);
  }

  async send(request: VaultHttpRequest): Promise<unknown> {
    const retries = this.config.HTTP.RETRIES_MAX_ATTEMPTS;
    for (let failed = 0; ; failed += 1) {
      try {
        return await this.attempt(request);
      } catch (error) {
        if (failed >= retries || !isRetriable(request, error)) throw error;
        await delay(BACKOFF_MS * 2 ** failed);
      }
    }
  }

  close(): void {
    this.agent.destroy();
  }

  private headers(request: VaultHttpRequest, payload: string | undefined): Http.OutgoingHttpHeaders {
    const headers: Http.OutgoingHttpHeaders = { 'x-vault-request': 'true' };
    if (request.token !== undefined) headers['x-vault-token'] = request.token;
    if (this.config.NAMESPACE !== '') headers['x-vault-namespace'] = this.config.NAMESPACE;
    if (payload !== undefined) headers['content-type'] = 'application/json';
    if (payload !== undefined) headers['content-length'] = Buffer.byteLength(payload);
    return headers;
  }

  private attempt(request: VaultHttpRequest): Promise<unknown> {
    const payload = request.body === undefined ? undefined : JSON.stringify(request.body);
    const url = `${this.base.href.replace(/\/+$/, '')}/v1/${request.path}`;
    const client = this.base.protocol === 'http:' ? this.modules.http : this.modules.https;
    return new Promise((resolve, reject) => {
      let connected = false;
      const fail = (cause: unknown): void => reject(new VaultRequestError(connected, cause));
      const outgoing = client.request(url, { method: request.method, agent: this.agent, headers: this.headers(request, payload) });
      const connectTimer = setTimeout(
        () => outgoing.destroy(new Error('Vault connection timed out')),
        this.config.HTTP.CONNECT_TIMEOUT * 1000,
      );
      const established = (): void => {
        connected = true;
        clearTimeout(connectTimer);
      };
      outgoing.on('socket', (socket) => {
        if (!socket.connecting) established();
        else socket.once(this.base.protocol === 'http:' ? 'connect' : 'secureConnect', established);
      });
      outgoing.setTimeout(this.config.HTTP.READ_TIMEOUT * 1000, () => outgoing.destroy(new Error('Vault read timed out')));
      outgoing.on('error', (error) => {
        clearTimeout(connectTimer);
        fail(error);
      });
      outgoing.on('response', (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', fail);
        response.on('end', () => {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) return reject(new VaultStatusError(status));
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve(text === '' ? null : JSON.parse(text));
          } catch {
            fail(new Error('Vault returned a body that is not JSON'));
          }
        });
      });
      outgoing.end(payload);
    });
  }
}

function isRetriable(request: VaultHttpRequest, error: unknown): boolean {
  if (error instanceof VaultRequestError) return !error.sent || request.method === 'GET';
  return error instanceof VaultStatusError && request.method === 'GET' && RETRIED_STATUSES.includes(error.status);
}
