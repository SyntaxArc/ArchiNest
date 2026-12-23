import type { Agent } from 'node:http';
import { httpExchange } from '@archinest/core';
import type { HttpExchangeRequest, HttpExchangeResponse, PaymentProxies } from '@archinest/core';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';

export class GatewayTransport {
  private readonly agents = new Map<string, Agent>();
  private shut = false;

  constructor(
    private readonly proxies: PaymentProxies,
    private readonly timeoutSeconds: number,
  ) {}

  get closed(): boolean {
    return this.shut;
  }

  send(url: string, request: Omit<HttpExchangeRequest, 'agent' | 'timeoutMs'>): Promise<HttpExchangeResponse> {
    if (this.shut) return Promise.reject(new Error('The gateway client is closed'));
    return httpExchange(url, { ...request, agent: this.agentFor(url), timeoutMs: this.timeoutSeconds * 1000 });
  }

  close(): void {
    this.shut = true;
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
  }

  private agentFor(url: string): Agent | undefined {
    const proxy = this.proxies.https || this.proxies.http;
    if (proxy === '') return undefined;
    const protocol = new URL(url).protocol;
    const existing = this.agents.get(protocol);
    if (existing !== undefined) return existing;
    const agent = protocol === 'http:' ? new HttpProxyAgent(proxy) : new HttpsProxyAgent(proxy);
    this.agents.set(protocol, agent);
    return agent;
  }
}
