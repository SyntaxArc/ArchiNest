import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  InvalidArgumentError,
  NetworkError,
  NotFoundError,
  PermissionDeniedError,
  UnavailableError,
  VaultAuthMethod,
  VaultConfigSection,
} from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { VaultAdapter } from './vault.adapter.js';

interface Seen {
  method: string;
  url: string;
  token: string;
  body: string;
}

type Reply = (seen: Seen) => { status?: number; body?: object };

let server: Server;
let requests: Seen[] = [];
let adapter: VaultAdapter | undefined;

async function read(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return body;
}

async function connect(reply: Reply, change: (config: VaultConfigSection) => void = () => undefined): Promise<VaultAdapter> {
  requests = [];
  server = createServer((request, response) => {
    void read(request).then((body) => {
      const seen = { method: request.method ?? '', url: request.url ?? '', token: String(request.headers['x-vault-token']), body };
      requests.push(seen);
      const answer = reply(seen);
      response.writeHead(answer.status ?? 200).end(answer.body === undefined ? '' : JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const config = new VaultConfigSection();
  config.ADDR = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  config.TOKEN = 'root';
  config.HTTP.RETRIES_MAX_ATTEMPTS = 0;
  change(config);
  adapter = new VaultAdapter(config);
  await adapter.connect();
  requests = [];
  return adapter;
}

const calls = (): string[] => requests.map((request) => `${request.method} ${request.url}`);

describe('VaultAdapter', () => {
  afterEach(async () => {
    adapter?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('uses the KV v2, lease and transit endpoints', async () => {
    const vault = await connect(({ url }) => {
      if (url.endsWith('?list=true')) return { body: { data: { keys: ['one'] } } };
      if (url.includes('/encrypt/')) return { body: { data: { ciphertext: 'vault:v1:x' } } };
      if (url.includes('/decrypt/')) return { body: { data: { plaintext: Buffer.from('héllo').toString('base64') } } };
      if (url.includes('/creds/')) return { body: { lease_id: 'id', lease_duration: 60, renewable: true, data: { username: 'u' } } };
      return { body: { data: { data: { key: 'value' } } } };
    });

    await expect(vault.readSecret('app/db')).resolves.toEqual({ key: 'value' });
    await vault.writeSecret('app/a b', { key: 'v' });
    await expect(vault.listSecrets('app')).resolves.toEqual(['one']);
    await vault.deleteSecret('app/db');
    await expect(vault.getDynamicCredentials('database', 'readonly')).resolves.toMatchObject({ leaseId: 'id', data: { username: 'u' } });
    await vault.getDynamicCredentials('ssh', 'otp', { ip: '127.0.0.1' });
    await expect(vault.renewLease('id', 30)).resolves.toMatchObject({ data: {} });
    await vault.revokeLease('id');
    await expect(vault.encrypt('k', 'héllo')).resolves.toBe('vault:v1:x');
    await expect(vault.decrypt('k', 'vault:v1:x')).resolves.toBe('héllo');

    expect(calls()).toEqual([
      'GET /v1/secret/data/app/db',
      'POST /v1/secret/data/app/a%20b',
      'GET /v1/secret/metadata/app?list=true',
      'DELETE /v1/secret/metadata/app/db',
      'GET /v1/database/creds/readonly',
      'POST /v1/ssh/creds/otp',
      'PUT /v1/sys/leases/renew',
      'PUT /v1/sys/leases/revoke',
      'POST /v1/transit/encrypt/k',
      'POST /v1/transit/decrypt/k',
    ]);
    expect(requests[6]?.body).toBe('{"lease_id":"id","increment":30}');
  });

  it('maps statuses to core errors and refuses bad arguments before any request', async () => {
    let status = 404;
    const vault = await connect(({ url }) => (url.endsWith('lookup-self') ? {} : { status }));

    await expect(vault.readSecret('x')).rejects.toThrow(NotFoundError);
    status = 403;
    await expect(vault.readSecret('x')).rejects.toThrow(PermissionDeniedError);
    status = 503;
    await expect(vault.readSecret('x')).rejects.toThrow(UnavailableError);
    requests = [];
    await expect(vault.readSecret('../sys/health')).rejects.toThrow(InvalidArgumentError);
    await expect(vault.writeSecret('x', {})).rejects.toThrow(InvalidArgumentError);
    await expect(vault.encrypt('..', 'a')).rejects.toThrow(InvalidArgumentError);
    await expect(vault.getDynamicCredentials('', 'role')).rejects.toThrow(InvalidArgumentError);
    expect(requests).toEqual([]);

    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await expect(vault.readSecret('x')).rejects.toThrow(NetworkError);
  });

  it('retries reads only', async () => {
    const vault = await connect(
      ({ url }) => (url.endsWith('lookup-self') ? {} : { status: 503 }),
      (config) => {
        config.HTTP.RETRIES_MAX_ATTEMPTS = 1;
      },
    );

    await expect(vault.writeSecret('x', { a: 1 })).rejects.toThrow(UnavailableError);
    await expect(vault.deleteSecret('x')).rejects.toThrow(UnavailableError);
    expect(requests).toHaveLength(2);
    await expect(vault.readSecret('x')).rejects.toThrow(UnavailableError);
    expect(requests).toHaveLength(4);
  });

  it('logs in once more when a login token is rejected', async () => {
    let issued = 0;
    const revoked = 'token-1';
    const vault = await connect(
      ({ url, token }) => {
        if (url.endsWith('login')) return { body: { auth: { client_token: `token-${(issued += 1)}` } } };
        if (url.endsWith('lookup-self')) return {};
        return token === revoked ? { status: 403 } : { body: { data: { data: { ok: '1' } } } };
      },
      (config) => {
        config.AUTH_METHOD = VaultAuthMethod.AppRole;
        Object.assign(config.APPROLE, { ROLE_ID: 'r', SECRET_ID: 's' });
      },
    );

    await expect(Promise.all([vault.readSecret('a'), vault.readSecret('b')])).resolves.toHaveLength(2);
    expect(issued).toBe(2);
    expect(vault.token).toBe('token-2');
  });

  it('caches reads, hands out copies and forgets them on writes', async () => {
    const vault = await connect(
      () => ({ body: { data: { data: { v: 'one' } } } }),
      (config) => {
        config.SECRET_CACHE_TTL = 60;
      },
    );

    const first = await vault.readSecret('a');
    first['v'] = 'changed';
    await expect(vault.readSecret('a')).resolves.toEqual({ v: 'one' });
    expect(requests).toHaveLength(1);
    await vault.writeSecret('a', { v: 'two' });
    await vault.readSecret('a');
    expect(requests).toHaveLength(3);
  });

  it('renews a token that is about to expire and leaves others alone', async () => {
    let renewable = true;
    const reply: Reply = ({ url }) => {
      if (url.endsWith('lookup-self')) return { body: { data: { ttl: 90, renewable } } };
      if (url.endsWith('renew-self')) return { body: { auth: { lease_duration: 600 } } };
      return { body: { data: { data: {} } } };
    };
    const renewing = (config: VaultConfigSection): void => {
      config.TOKEN_RENEWAL.AUTO_RENEW_TOKEN = true;
      config.TOKEN_RENEWAL.RENEW_THRESHOLD_SECONDS = 120;
    };
    const vault = await connect(reply, renewing);
    await vault.readSecret('a');
    await vault.readSecret('a');
    expect(vault.tokenRenewCount).toBe(1);

    vault.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    renewable = false;
    const fixed = await connect(reply, renewing);
    await fixed.readSecret('a');
    expect(fixed.tokenRenewCount).toBe(0);

  });
});
