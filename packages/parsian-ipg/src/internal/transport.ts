import type { Agent } from 'node:http';
import { ConfigurationError, httpExchange } from '@archinest/core';
import type { HttpExchangeRequest, HttpExchangeResponse, PaymentProxies } from '@archinest/core';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { environmentProxy } from './proxy-env.js';
import { socksAgent } from './socks.js';

const PROXY_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

function proxyUrl(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !PROXY_PROTOCOLS.has(url.protocol)) {
    throw new ConfigurationError({ operation: 'gateway_proxy', reason: 'a proxy must be an http, https, socks5 or socks5h URL' });
  }
  return url;
}

export class GatewayTransport {
  private readonly agents = new Map<string, Agent>();
  private readonly configured: URL | undefined;
  private shut = false;

  constructor(
    proxies: PaymentProxies,
    private readonly timeoutSeconds: number,
  ) {
    const value = proxies.https || proxies.http || proxies.socks5 || proxies.socks5h;
    this.configured = value ? proxyUrl(value) : undefined;
  }

  get closed(): boolean {
    return this.shut;
  }

  send(url: string, request: Omit<HttpExchangeRequest, 'agent' | 'timeoutMs'>): Promise<HttpExchangeResponse> {
    if (this.shut) return Promise.reject(new Error('The gateway client is closed'));
    return httpExchange(url, { ...request, agent: this.agentFor(new URL(url)), timeoutMs: this.timeoutSeconds * 1000 });
  }

  close(): void {
    this.shut = true;
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
  }

  private proxyFor(url: URL): URL | undefined {
    if (this.configured !== undefined) return this.configured;
    const value = environmentProxy(url);
    return value === undefined ? undefined : proxyUrl(value);
  }

  private agentFor(url: URL): Agent | undefined {
    const proxy = this.proxyFor(url);
    if (proxy === undefined) return undefined;
    const key = `${url.protocol}//${proxy.href}`;
    const existing = this.agents.get(key);
    if (existing !== undefined) return existing;
    const agent = this.createAgent(proxy, url.protocol === 'https:');
    this.agents.set(key, agent);
    return agent;
  }

  private createAgent(proxy: URL, secure: boolean): Agent {
    if (proxy.protocol.startsWith('socks')) return socksAgent(proxy, secure, this.timeoutSeconds * 1000);
    return secure ? new HttpsProxyAgent(proxy) : new HttpProxyAgent(proxy);
  }
}
