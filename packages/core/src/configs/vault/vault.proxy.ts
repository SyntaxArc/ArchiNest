import http from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';

type ConnectionCallback = (error: Error | null, stream: Duplex) => void;

function variable(...names: string[]): string {
  return names.map((name) => process.env[name]).find((value) => value !== undefined && value !== '') ?? '';
}

function isBypassed(target: URL): boolean {
  const entries = variable('no_proxy', 'NO_PROXY')
    .split(',')
    .map((entry) => entry.trim().replace(/^\*?\./, ''))
    .filter((entry) => entry !== '');
  return entries.some(
    (entry) => entry === '*' || entry === target.host || target.hostname === entry || target.hostname.endsWith(`.${entry}`),
  );
}

export function proxyFor(target: URL): URL | undefined {
  const scheme = target.protocol === 'https:' ? 'https' : 'http';
  const proxy = variable(`${scheme}_proxy`, `${scheme.toUpperCase()}_PROXY`);
  if (proxy === '' || isBypassed(target)) return undefined;
  return new URL(proxy.includes('://') ? proxy : `http://${proxy}`);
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
