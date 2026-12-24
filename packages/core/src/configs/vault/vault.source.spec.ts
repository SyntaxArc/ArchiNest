import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigurationError } from '../../models/errors/system.errors.js';
import { VaultConfigSection } from '../sections/vault.section.js';
import { awsLoginBody, awsSigningKey } from './vault.aws.js';
import { createVaultClient } from './vault.client.js';
import { vaultConfigFromEnv } from './vault.env.js';
import { BaseConfig } from '../base.config.js';
import { loadVaultSecrets } from './vault.source.js';

interface Seen {
  method: string;
  url: string;
  token: string | undefined;
  body: string;
}

type Reply = (seen: Seen) => { status?: number; body?: object };

let server: Server | undefined;
let requests: Seen[] = [];

async function read(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return body;
}

async function serve(reply: Reply): Promise<Record<string, string>> {
  requests = [];
  server = createServer((request, response) => {
    void read(request).then((body) => {
      const seen = { method: request.method ?? '', url: request.url ?? '', token: request.headers['x-vault-token'] as string, body };
      requests.push(seen);
      const answer = seen.url.endsWith('lookup-self') ? { body: { data: {} } } : reply(seen);
      response.writeHead(answer.status ?? 200).end(JSON.stringify(answer.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  return {
    VAULT__ENABLED: 'true',
    VAULT__ADDR: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    VAULT__TOKEN: 'test-token',
    VAULT__SECRET_PATHS: '["app/a","app/b"]',
    VAULT__HTTP__RETRIES_MAX_ATTEMPTS: '1',
  };
}

const secret = (data: object): { body: object } => ({ body: { data: { data } } });

const dataRequests = (): string[] => requests.map((request) => request.url).filter((url) => !url.endsWith('lookup-self'));

describe('loadVaultSecrets', () => {
  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise((resolve) => (server === undefined ? resolve(undefined) : server.close(resolve)));
    server = undefined;
  });

  it('merges paths in order over the environment and flattens nested values', async () => {
    const env = await serve(({ url }) =>
      url.endsWith('app/a') ? secret({ REDIS__MASTER_HOST: 'a', HTTP: { CORS: { ALLOW_ORIGINS: ['x', 'y'] } } }) : secret({ REDIS__MASTER_HOST: 'b' }),
    );

    const config = await BaseConfig.loadAsync({ env: { ...env, REDIS__MASTER_HOST: 'from-env', REDIS__PORT: '1' } });

    expect(dataRequests()).toEqual(['/v1/secret/data/app/a', '/v1/secret/data/app/b']);
    expect(config.REDIS).toMatchObject({ MASTER_HOST: 'b', PORT: 1 });
    expect(config.HTTP.CORS.ALLOW_ORIGINS).toEqual(['x', 'y']);
  });

  it('needs an asynchronous load', async () => {
    const env = await serve(() => secret({}));

    expect(() => BaseConfig.load({ env })).toThrow(/AppConfig.loadAsync\(\)/);
    expect(requests).toEqual([]);
  });

  it('retries server errors and not client errors', async () => {
    let calls = 0;
    const env = await serve(() => ((calls += 1) === 1 ? { status: 503 } : secret({ A__B: 1 })));
    await expect(loadVaultSecrets({ ...env, VAULT__SECRET_PATHS: 'one' })).resolves.toEqual({ A__B: '1' });
    expect(calls).toBe(2);
    server?.close();

    const denied = await serve(() => ({ status: 403 }));
    await expect(loadVaultSecrets(denied)).rejects.toThrow(ConfigurationError);
    expect(dataRequests()).toHaveLength(1);
  });

  it('never puts the token into the error', async () => {
    const env = await serve(() => ({ status: 403, body: { errors: ['test-token'] } }));
    const error = await loadVaultSecrets(env).catch((caught: unknown) => caught as ConfigurationError);

    expect(JSON.stringify([error, String((error as ConfigurationError).cause)])).not.toContain('test-token');
  });

  it('logs in with AppRole and reads with the issued token', async () => {
    const env = await serve(({ url }) => (url.endsWith('login') ? { body: { auth: { client_token: 'issued' } } } : secret({})));
    await loadVaultSecrets({ ...env, VAULT__AUTH_METHOD: 'AppRole', VAULT__APPROLE__ROLE_ID: 'r', VAULT__APPROLE__SECRET_ID: 's' });

    expect(requests[0]).toMatchObject({ method: 'POST', url: '/v1/auth/approle/login', body: '{"role_id":"r","secret_id":"s"}' });
    expect(requests.at(-1)?.token).toBe('issued');
  });

  it('rejects a token Vault does not accept', async () => {
    requests = [];
    server = createServer((_request, response) => response.writeHead(403).end());
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const config = new VaultConfigSection();
    config.ADDR = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    config.TOKEN = 'nope';

    await expect(createVaultClient(config)).rejects.toThrow(ConfigurationError);
  });

  it('reports an unreachable server without its address in the message', async () => {
    const config = new VaultConfigSection();
    config.ADDR = 'http://127.0.0.1:1';
    config.TOKEN = 'x';
    config.HTTP.RETRIES_MAX_ATTEMPTS = 0;

    const error = await createVaultClient(config).catch((caught: unknown) => caught as ConfigurationError);

    expect(error).toBeInstanceOf(ConfigurationError);
    expect((error as ConfigurationError).message).not.toContain('127.0.0.1');
  });

  it('parses VERIFY_SSL strictly and accepts secret paths as a list', () => {
    expect(vaultConfigFromEnv({ VAULT__TLS__VERIFY_SSL: 'OFF' }).TLS.VERIFY_SSL).toBe(false);
    expect(vaultConfigFromEnv({ VAULT__TLS__VERIFY_SSL: '' }).TLS.VERIFY_SSL).toBe(true);
    expect(() => vaultConfigFromEnv({ VAULT__TLS__VERIFY_SSL: 't' })).toThrow(ConfigurationError);
    expect(vaultConfigFromEnv({ VAULT__SECRET_PATHS: 'a, b' }).SECRET_PATHS).toEqual(['a', 'b']);
    expect(() => vaultConfigFromEnv({ VAULT__SECRET_PATHS: '[a' })).toThrow(ConfigurationError);
  });

  it('signs the AWS identity request', () => {
    const key = awsSigningKey('wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', '20120215', 'us-east-1', 'iam');
    expect(key.toString('hex')).toBe('f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d');

    const config = new VaultConfigSection();
    Object.assign(config.AWS, { ACCESS_KEY: 'AKIA', SECRET_KEY: 'hidden-key', ROLE: 'r' });
    const body = awsLoginBody(config.AWS, new Date('2026-01-02T03:04:05.000Z'));
    const headers = Buffer.from(body['iam_request_headers'] as string, 'base64').toString('utf8');

    expect(headers).toContain('Credential=AKIA/20260102/us-east-1/sts/aws4_request');
    expect(headers).not.toContain('hidden-key');
    expect(body['role']).toBe('r');
  });
});
