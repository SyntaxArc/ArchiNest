import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigurationError } from '../../models/errors/system.errors.js';
import { loadVaultSecrets, withVaultSecrets } from './vault.source.js';

const ENV = {
  VAULT__ENABLED: 'true',
  VAULT__ADDR: 'http://vault.test/',
  VAULT__TOKEN: 'test-token',
  VAULT__SECRET_PATHS: '["app/a","app/b"]',
  REDIS__HOST: 'from-env',
  REDIS__PORT: '1',
};

function secret(data: object): Response {
  return new Response(JSON.stringify({ data: { data } }), { status: 200 });
}

describe('loadVaultSecrets', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('merges paths in order over the environment and flattens nested values', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return url.endsWith('app/a') ? secret({ REDIS__HOST: 'a', HTTP: { CORS: { ALLOW_ORIGINS: ['x', 'y'] } } }) : secret({ REDIS__HOST: 'b' });
    });

    const env = await withVaultSecrets(ENV);

    expect(calls).toEqual(['http://vault.test/v1/secret/data/app/a', 'http://vault.test/v1/secret/data/app/b']);
    expect(env).toMatchObject({ REDIS__HOST: 'b', REDIS__PORT: '1', HTTP__CORS__ALLOW_ORIGINS: 'x,y' });
  });

  it('retries server errors and not client errors', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return calls === 1 ? new Response('', { status: 503 }) : secret({ A__B: 1 });
    });
    await expect(loadVaultSecrets({ ...ENV, VAULT__SECRET_PATHS: 'one' })).resolves.toEqual({ A__B: '1' });

    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    await expect(loadVaultSecrets(ENV)).rejects.toThrow(ConfigurationError);
  });

  it('never puts the token into the error', async () => {
    vi.stubGlobal('fetch', async () => new Response('test-token', { status: 403 }));
    const error = await loadVaultSecrets(ENV).catch((caught: unknown) => caught as ConfigurationError);

    expect(JSON.stringify([error, (error as ConfigurationError).message, String((error as ConfigurationError).cause)])).not.toContain(
      'test-token',
    );
  });

  it('refuses TLS settings it cannot honour and unsupported methods', async () => {
    await expect(loadVaultSecrets({ ...ENV, VAULT__TLS__VERIFY_SSL: 'false' })).rejects.toThrow(ConfigurationError);
    await expect(loadVaultSecrets({ ...ENV, VAULT__AUTH_METHOD: 'aws' })).rejects.toThrow(ConfigurationError);
  });
});
