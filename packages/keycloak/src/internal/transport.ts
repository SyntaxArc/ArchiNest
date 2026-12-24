import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import type { Duplex } from 'node:stream';
import { ConfigurationError } from '@archinest/core';
import type { KeycloakConfigSection, KeycloakTlsConfigSection } from '@archinest/core';
import { environmentProxy } from './proxy-env.js';

type OnResponse = (response: http.IncomingMessage) => void;
type Connected = (error: Error | null, socket?: Duplex) => void;

function tlsOptions({ VERIFY_SSL, CLIENT_CERT_FILE, CLIENT_KEY_FILE }: KeycloakTlsConfigSection): https.AgentOptions {
  const options: https.AgentOptions = { rejectUnauthorized: VERIFY_SSL !== false };
  if (typeof VERIFY_SSL === 'string') options.ca = readFileSync(VERIFY_SSL);
  if (CLIENT_CERT_FILE !== '') {
    options.cert = readFileSync(CLIENT_CERT_FILE);
    options.key = readFileSync(CLIENT_KEY_FILE === '' ? CLIENT_CERT_FILE : CLIENT_KEY_FILE);
  }
  return options;
}

function proxyUrl(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new ConfigurationError({ operation: 'keycloak_proxy', reason: 'KEYCLOAK__PROXIES must hold http or https URLs' });
  }
  return url;
}

function proxyHeaders(proxy: URL): Record<string, string> {
  if (proxy.username === '') return {};
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  return { 'proxy-authorization': `Basic ${Buffer.from(credentials).toString('base64')}` };
}

function proxyAddress(proxy: URL): { host: string; port: number } {
  const fallback = proxy.protocol === 'https:' ? 443 : 80;
  return { host: proxy.hostname.replace(/^\[|\]$/g, ''), port: proxy.port === '' ? fallback : Number(proxy.port) };
}

class TunnelAgent extends https.Agent {
  constructor(
    private readonly proxy: URL,
    private readonly timeoutMs: number,
    options: https.AgentOptions,
  ) {
    super(options);
  }

  override createConnection(options: http.ClientRequestArgs, callback?: (error: Error | null, socket: Duplex) => void): undefined {
    const connected = callback as Connected;
    const host = String(options.host);
    const authority = `${host.includes(':') ? `[${host}]` : host}:${String(options.port)}`;
    const connect = (this.proxy.protocol === 'https:' ? https : http).request({
      ...proxyAddress(this.proxy),
      method: 'CONNECT',
      path: authority,
      headers: { host: authority, ...proxyHeaders(this.proxy) },
    });
    connect.setTimeout(this.timeoutMs, () => connect.destroy(new Error('the proxy did not answer in time')));
    connect.on('error', (error) => connected(error));
    connect.on('connect', (response, socket) => {
      socket.setTimeout(0);
      if (response.statusCode === 200) {
        connected(null, tls.connect({ ...(options as tls.ConnectionOptions), path: undefined, socket }));
        return;
      }
      socket.destroy();
      connected(new Error(`the proxy answered ${String(response.statusCode)}`));
    });
    connect.end();
    return undefined;
  }
}

export class KeycloakTransport {
  private readonly agentOptions: http.AgentOptions;
  private readonly httpAgent: http.Agent;
  private readonly httpsAgent: https.Agent;
  private readonly tunnels = new Map<string, TunnelAgent>();
  private readonly proxies: ReadonlyMap<string, URL>;

  constructor(private readonly config: KeycloakConfigSection) {
    const { POOL_MAXSIZE } = config;
    this.agentOptions = { keepAlive: true, ...(POOL_MAXSIZE === undefined ? {} : { maxSockets: POOL_MAXSIZE }) };
    this.httpAgent = new http.Agent(this.agentOptions);
    this.httpsAgent = new https.Agent({ ...this.agentOptions, ...tlsOptions(config.TLS) });
    this.proxies = new Map(
      Object.entries(config.PROXIES).map(([key, value]) => [key.replace(/:\/\/$/, '').toLowerCase(), proxyUrl(value)]),
    );
  }

  request(url: URL, method: string, headers: Record<string, string>, onResponse: OnResponse): http.ClientRequest {
    const proxy = this.proxyFor(url);
    if (url.protocol === 'https:') {
      const agent = proxy === undefined ? this.httpsAgent : this.tunnelThrough(proxy);
      return https.request(url, { method, headers, agent }, onResponse);
    }
    if (proxy === undefined) return http.request(url, { method, headers, agent: this.httpAgent }, onResponse);
    const forwarded = {
      ...proxyAddress(proxy),
      method,
      path: url.href,
      headers: { ...headers, host: url.host, ...proxyHeaders(proxy) },
    };
    return (proxy.protocol === 'https:' ? https : http).request(forwarded, onResponse);
  }

  close(): void {
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
    for (const agent of this.tunnels.values()) agent.destroy();
    this.tunnels.clear();
  }

  private proxyFor(url: URL): URL | undefined {
    if (this.proxies.size > 0) return this.proxies.get(url.protocol.slice(0, -1)) ?? this.proxies.get('all');
    const value = environmentProxy(url);
    return value === undefined ? undefined : proxyUrl(value);
  }

  private tunnelThrough(proxy: URL): TunnelAgent {
    const existing = this.tunnels.get(proxy.href);
    if (existing !== undefined) return existing;
    const options = { ...this.agentOptions, ...tlsOptions(this.config.TLS) };
    const agent = new TunnelAgent(proxy, this.config.TIMEOUT * 1000, options);
    this.tunnels.set(proxy.href, agent);
    return agent;
  }
}
