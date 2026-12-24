import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import type { VaultConfigSection } from '../sections/vault.section.js';
import { VaultRequestError, VaultStatusError } from './vault.failures.js';
import { TunnelAgent, proxyFor, proxyHeaders } from './vault.proxy.js';

const RETRIED_STATUSES = [500, 502, 503, 504];
const BACKOFF_MS = 300;
const MAX_REDIRECTS = 5;
const METHOD_PRESERVING = [307, 308];
const READ_REDIRECTS = [301, 302, 303];

export interface VaultHttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  token?: string;
  body?: Readonly<Record<string, unknown>>;
}

async function pemFile(path: string): Promise<Buffer | undefined> {
  return path === '' ? undefined : readFile(path);
}

async function tlsOptions(config: VaultConfigSection): Promise<https.AgentOptions> {
  const { VERIFY_SSL, CA_CERT_PATH, CLIENT_CERT_PATH, CLIENT_KEY_PATH } = config.TLS;
  const environmentBundle = VERIFY_SSL ? (process.env['REQUESTS_CA_BUNDLE'] ?? '') : '';
  return {
    keepAlive: true,
    rejectUnauthorized: VERIFY_SSL || CA_CERT_PATH !== '',
    ca: await pemFile(CA_CERT_PATH === '' ? environmentBundle : CA_CERT_PATH),
    cert: await pemFile(CLIENT_CERT_PATH),
    key: await pemFile(CLIENT_KEY_PATH),
  };
}

export class VaultTransport {
  private readonly agents = new Map<string, http.Agent>();

  private constructor(
    private readonly config: VaultConfigSection,
    private readonly base: URL,
    private readonly tls: https.AgentOptions,
  ) {}

  static async create(config: VaultConfigSection): Promise<VaultTransport> {
    const base = new URL(config.ADDR.replace(/\/+$/, ''));
    return new VaultTransport(config, base, base.protocol === 'http:' ? {} : await tlsOptions(config));
  }

  async send(request: VaultHttpRequest): Promise<unknown> {
    const retries = this.config.HTTP.RETRIES_MAX_ATTEMPTS;
    for (let failed = 0; ; failed += 1) {
      try {
        return await this.follow(request, new URL(`${this.base.href.replace(/\/+$/, '')}/v1/${request.path}`), 0);
      } catch (error) {
        if (failed >= retries || !isRetriable(request, error)) throw error;
        await delay(BACKOFF_MS * 2 ** failed);
      }
    }
  }

  close(): void {
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
  }

  private async follow(request: VaultHttpRequest, url: URL, hops: number): Promise<unknown> {
    try {
      return await this.attempt(request, url);
    } catch (error) {
      const next = redirectTarget(request.method, url, error);
      if (next === undefined || hops >= MAX_REDIRECTS) throw error;
      return this.follow(request, next, hops + 1);
    }
  }

  private agentFor(url: URL, proxy: URL | undefined): http.Agent {
    const isSecure = url.protocol === 'https:';
    const key = `${url.protocol}${proxy?.href ?? ''}`;
    const existing = this.agents.get(key);
    if (existing !== undefined) return existing;
    const timeout = this.config.HTTP.CONNECT_TIMEOUT * 1000;
    const created = !isSecure
      ? new http.Agent({ keepAlive: true })
      : proxy === undefined
        ? new https.Agent(this.tls)
        : new TunnelAgent(proxy, timeout, this.tls);
    this.agents.set(key, created);
    return created;
  }

  private open(request: VaultHttpRequest, url: URL, payload: string | undefined): http.ClientRequest {
    const proxy = proxyFor(url);
    const agent = this.agentFor(url, proxy);
    const options = { method: request.method, agent, headers: this.headers(request, payload) };
    if (url.protocol === 'https:') return https.request(url, options);
    if (proxy === undefined) return http.request(url, options);
    const headers = { ...options.headers, host: url.host, ...proxyHeaders(proxy) };
    return http.request({ ...options, headers, host: proxy.hostname, port: proxy.port, path: url.href });
  }

  private headers(request: VaultHttpRequest, payload: string | undefined): http.OutgoingHttpHeaders {
    const headers: http.OutgoingHttpHeaders = { 'x-vault-request': 'true' };
    if (request.token !== undefined) headers['x-vault-token'] = request.token;
    if (this.config.NAMESPACE !== '') headers['x-vault-namespace'] = this.config.NAMESPACE;
    if (payload !== undefined) headers['content-type'] = 'application/json';
    if (payload !== undefined) headers['content-length'] = Buffer.byteLength(payload);
    return headers;
  }

  private attempt(request: VaultHttpRequest, url: URL): Promise<unknown> {
    const payload = request.body === undefined ? undefined : JSON.stringify(request.body);
    return new Promise((resolve, reject) => {
      let connected = false;
      const fail = (cause: unknown): void => reject(new VaultRequestError(connected, cause));
      const outgoing = this.open(request, url, payload);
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
        else socket.once(url.protocol === 'http:' ? 'connect' : 'secureConnect', established);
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
          if (status < 200 || status >= 300) return reject(new VaultStatusError(status, response.headers.location));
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

function redirectTarget(method: VaultHttpRequest['method'], from: URL, error: unknown): URL | undefined {
  if (!(error instanceof VaultStatusError) || error.location === undefined) return undefined;
  const isFollowed = METHOD_PRESERVING.includes(error.status) || (method === 'GET' && READ_REDIRECTS.includes(error.status));
  if (!isFollowed) return undefined;
  const target = new URL(error.location, from);
  return target.protocol === from.protocol ? target : undefined;
}

function isRetriable(request: VaultHttpRequest, error: unknown): boolean {
  if (error instanceof VaultRequestError) return !error.sent || request.method === 'GET';
  return error instanceof VaultStatusError && request.method === 'GET' && RETRIED_STATUSES.includes(error.status);
}
