import http from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';
import { environmentProxy } from '../environment-proxy.js';

type ConnectionCallback = (error: Error | null, stream: Duplex) => void;

export function proxyFor(target: URL): URL | undefined {
  const proxy = environmentProxy(target);
  return proxy === undefined ? undefined : new URL(proxy);
}

export function proxyHeaders(proxy: URL): Record<string, string> {
  if (proxy.username === '' && proxy.password === '') return {};
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  return { 'proxy-authorization': `Basic ${Buffer.from(credentials).toString('base64')}` };
}

export class TunnelAgent extends https.Agent {
  constructor(
    private readonly proxy: URL,
    private readonly connectTimeoutMs: number,
    options: https.AgentOptions,
  ) {
    super(options);
  }

  override createConnection(options: http.ClientRequestArgs, callback?: ConnectionCallback): undefined {
    const target = options as tls.ConnectionOptions;
    const authority = `${target.host}:${target.port}`;
    const client = this.proxy.protocol === 'https:' ? https : http;
    const tunnel = client.request({
      host: this.proxy.hostname,
      port: this.proxy.port,
      method: 'CONNECT',
      path: authority,
      headers: { host: authority, ...proxyHeaders(this.proxy) },
      timeout: this.connectTimeoutMs,
    });
    const fail = (error: Error): void => callback?.(error, tunnel.socket as Duplex);
    tunnel.on('timeout', () => tunnel.destroy(new Error('The proxy did not answer')));
    tunnel.on('error', fail);
    tunnel.on('connect', (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        fail(new Error(`The proxy refused the tunnel with status ${response.statusCode}`));
        return;
      }
      socket.setTimeout(0);
      const secure = tls.connect({ ...target, socket, path: undefined });
      secure.once('secureConnect', () => callback?.(null, secure));
      secure.once('error', fail);
    });
    tunnel.end();
  }
}
