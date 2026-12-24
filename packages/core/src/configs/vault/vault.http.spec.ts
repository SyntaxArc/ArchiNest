import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VaultConfigSection } from '../sections/vault.section.js';
import { VaultStatusError } from './vault.failures.js';
import { VaultTransport } from './vault.http.js';

const servers: Server[] = [];

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<{ server: Server; url: string }> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

async function transport(address: string): Promise<VaultTransport> {
  const config = new VaultConfigSection();
  config.ADDR = address;
  config.HTTP.RETRIES_MAX_ATTEMPTS = 0;
  return VaultTransport.create(config);
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

function redirect(status: number, location: () => string) {
  return (_request: IncomingMessage, response: ServerResponse): void => {
    response.writeHead(status, { location: location() }).end();
  };
}

describe('VaultTransport redirects', () => {
  it('keeps the method, body and token on a temporary redirect', async () => {
    const seen: string[] = [];
    const active = await listen((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        seen.push(`${request.method} ${request.url} ${String(request.headers['x-vault-token'])} ${body}`);
        response.end('{"data":{}}');
      });
    });
    const standby = await listen(redirect(307, () => `${active.url}/v1/secret/a`));
    const client = await transport(standby.url);

    await expect(client.send({ method: 'POST', path: 'secret/a', token: 't', body: { k: 1 } })).resolves.toEqual({ data: {} });
    expect(seen).toEqual(['POST /v1/secret/a t {"k":1}']);
    client.close();
  });

  it('does not repeat a write on a found redirect and stops a loop', async () => {
    const found = await listen(redirect(302, () => '/v1/other'));
    const looping = await listen(redirect(307, () => '/v1/again'));

    await expect((await transport(found.url)).send({ method: 'POST', path: 'a' })).rejects.toThrow(VaultStatusError);
    await expect((await transport(looping.url)).send({ method: 'GET', path: 'a' })).rejects.toThrow(VaultStatusError);
  });
});

describe('VaultTransport proxies', () => {
  it('sends plain requests through HTTP_PROXY unless NO_PROXY matches', async () => {
    const paths: string[] = [];
    const proxy = await listen((request, response) => {
      paths.push(request.url ?? '');
      response.end('{"via":"proxy"}');
    });
    vi.stubEnv('http_proxy', '');
    vi.stubEnv('HTTP_PROXY', proxy.url);
    vi.stubEnv('no_proxy', '');
    vi.stubEnv('NO_PROXY', '');

    await expect((await transport('http://vault.test:8200')).send({ method: 'GET', path: 'a' })).resolves.toEqual({ via: 'proxy' });
    expect(paths).toEqual(['http://vault.test:8200/v1/a']);

    vi.stubEnv('NO_PROXY', 'vault.test');
    await expect((await transport('http://vault.test:8200')).send({ method: 'GET', path: 'a' })).rejects.toThrow('request to Vault');
  });
});

