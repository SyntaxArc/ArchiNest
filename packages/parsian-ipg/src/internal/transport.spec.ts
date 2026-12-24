import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { createServer as createTcpServer, connect } from 'node:net';
import type { AddressInfo, Socket, Server as TcpServer } from 'node:net';
import { ConfigurationError } from '@archinest/core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GatewayTransport } from './transport.js';

const NONE = { http: '', https: '' };

function listen(server: Server | TcpServer): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function socksProxy(targetPort: () => number, seen: Buffer[]): TcpServer {
  return createTcpServer((client: Socket) => {
    let step = 0;
    client.on('data', (chunk) => {
      step += 1;
      if (step === 1) return void client.write(Buffer.from([5, chunk.includes(2) ? 2 : 0]));
      if (step === 2 && chunk[0] === 1) {
        seen.push(chunk);
        return void client.write(Buffer.from([1, 0]));
      }
      seen.push(chunk);
      const upstream = connect(targetPort(), '127.0.0.1', () => {
        client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        client.removeAllListeners('data');
        client.pipe(upstream).pipe(client);
      });
    });
  });
}

describe('gateway transport proxies', () => {
  const seen: Buffer[] = [];
  const transports: GatewayTransport[] = [];
  let target: Server;
  let targetPort: number;
  let proxy: TcpServer;
  let proxyPort: number;

  beforeAll(async () => {
    target = createServer((request, response) => response.end(`${request.headers.host ?? ''}${request.url ?? ''}`));
    targetPort = await listen(target);
    proxy = socksProxy(() => targetPort, seen);
    proxyPort = await listen(proxy);
  });
  afterEach(() => {
    for (const transport of transports.splice(0)) transport.close();
    vi.unstubAllEnvs();
    seen.length = 0;
  });
  afterAll(() => {
    target.close();
    proxy.close();
  });

  const get = async (proxies: ConstructorParameters<typeof GatewayTransport>[0], url: string): Promise<string> => {
    const transport = new GatewayTransport(proxies, 5);
    transports.push(transport);
    return (await transport.send(url, { method: 'GET' })).text;
  };

  it('tunnels through socks5h with the name left to the proxy', async () => {
    await expect(get({ ...NONE, socks5h: `socks5h://me:pw@127.0.0.1:${proxyPort}` }, 'http://pec.invalid/sale')).resolves.toBe(
      'pec.invalid/sale',
    );
    expect(seen[0]).toStrictEqual(Buffer.from([1, 2, 109, 101, 2, 112, 119]));
    expect(seen[1]?.subarray(0, 16).toString('latin1')).toBe('\x05\x01\x00\x03\x0Bpec.invalid');
  });

  it('resolves the name itself for socks5', async () => {
    await expect(get({ ...NONE, socks5: `socks5://127.0.0.1:${proxyPort}` }, `http://localhost:${targetPort}/x`)).resolves.toBe(
      `localhost:${targetPort}/x`,
    );
    expect([1, 4]).toContain(seen[0]?.[3]);
  });

  it('takes the proxy of the environment when none is configured', async () => {
    vi.stubEnv('ALL_PROXY', `socks5h://127.0.0.1:${proxyPort}`);
    await expect(get(NONE, 'http://pec.invalid/env')).resolves.toBe('pec.invalid/env');
  });

  it('refuses a proxy it cannot use', () => {
    expect(() => new GatewayTransport({ ...NONE, https: 'socks4://127.0.0.1:1' }, 5)).toThrow(ConfigurationError);
  });
});
