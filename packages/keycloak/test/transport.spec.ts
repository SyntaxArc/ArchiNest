import { createServer, request } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { ConfigurationError, KeycloakConfigSection } from '@archinest/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { KeycloakAdapter } from '../src/index.js';
import { FakeKeycloakServer } from './fake-keycloak-server.js';

const keycloak = new FakeKeycloakServer();
const seen: { line: string; headers: IncomingHttpHeaders }[] = [];
let proxy: Server;
let proxyUrl: string;

const WELL_KNOWN = '/realms/r/.well-known/openid-configuration';

function config(overrides: Partial<KeycloakConfigSection> = {}): KeycloakConfigSection {
  return Object.assign(new KeycloakConfigSection(), { SERVER_URL: keycloak.url, REALM_NAME: 'r', MAX_RETRIES: 0 }, overrides);
}

async function health(section: KeycloakConfigSection): Promise<string> {
  const adapter = new KeycloakAdapter(section);
  const { status } = await adapter.check();
  adapter.onModuleDestroy();
  return status;
}

describe('the connection to Keycloak', () => {
  beforeAll(async () => {
    await keycloak.start();
    proxy = createServer((incoming, outgoing) => {
      seen.push({ line: `${incoming.method} ${incoming.url}`, headers: incoming.headers });
      const forwarded = request(incoming.url as string, { method: incoming.method, headers: incoming.headers }, (reply) => {
        outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(outgoing);
      });
      incoming.pipe(forwarded);
    });
    proxy.on('connect', (incoming, socket) => {
      seen.push({ line: `CONNECT ${incoming.url}`, headers: incoming.headers });
      const [host = '', port = ''] = (incoming.url as string).split(':');
      const upstream = connect(Number(port), host, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(socket).pipe(upstream);
      });
      upstream.on('error', () => socket.destroy());
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    proxyUrl = `http://user:secret@127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    proxy.closeAllConnections();
    proxy.close();
    await keycloak.stop();
  });
  beforeEach(() => {
    seen.length = 0;
    keycloak.on('GET', WELL_KNOWN, { body: { issuer: 'x' } });
  });

  it('sends the custom headers with every request', async () => {
    await health(config({ CUSTOM_HEADERS: { 'X-Tenant': 'a' } }));

    expect(keycloak.requests.at(-1)?.headers['x-tenant']).toBe('a');
  });

  it.each(['http', 'http://', 'all://'])('goes through the proxy configured for %s', async (key) => {
    expect(await health(config({ PROXIES: { [key]: proxyUrl } }))).toBe('up');

    expect(seen).toMatchObject([
      { line: `GET ${keycloak.url}${WELL_KNOWN}`, headers: { 'proxy-authorization': 'Basic dXNlcjpzZWNyZXQ=' } },
    ]);
  });

  it('asks an https server for a tunnel', async () => {
    const secure = keycloak.url.replace('http:', 'https:');

    expect(await health(config({ SERVER_URL: secure, PROXIES: { https: proxyUrl }, TIMEOUT: 2 }))).toBe('down');

    expect(seen.map((entry) => entry.line)).toEqual([`CONNECT ${new URL(secure).host}`]);
  });

  it('refuses a proxy that is not http or https', () => {
    expect(() => new KeycloakAdapter(config({ PROXIES: { http: 'socks5://127.0.0.1:1' } }))).toThrow(ConfigurationError);
  });

  it('takes the proxy from the environment when none is configured', async () => {
    const before = { http_proxy: process.env['http_proxy'], no_proxy: process.env['no_proxy'] };
    process.env['http_proxy'] = proxyUrl;
    process.env['no_proxy'] = 'other.test';
    try {
      await health(config());
      process.env['no_proxy'] = '127.0.0.1';
      await health(config());
    } finally {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    expect(seen).toHaveLength(1);
  });

  it('refuses admin calls until they are switched on', async () => {
    const adapter = new KeycloakAdapter(config({ CLIENT_ID: 'app', CLIENT_SECRET_KEY: 'secret' }));

    await expect(adapter.users.get('u1')).rejects.toThrow(/KEYCLOAK__ADMIN__IS_ENABLED/);
    adapter.onModuleDestroy();
  });
});
