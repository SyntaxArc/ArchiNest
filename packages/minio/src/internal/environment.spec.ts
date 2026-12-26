import { ConfigError, loadEnv, MinioConfigSection } from '@archinest/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildClient } from './client.js';
import { caBundle, proxiesFor, regionOf, usesPathStyle } from './environment.js';

function config(changes: Partial<MinioConfigSection> = {}): MinioConfigSection {
  return Object.assign(new MinioConfigSection(), { ENDPOINT: 'localhost:9000' }, changes);
}

function load(env: Record<string, string>): MinioConfigSection {
  return loadEnv({ MINIO: new MinioConfigSection() }, env).MINIO;
}

const PROXY_VARIABLES = ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'];

afterEach(() => vi.unstubAllEnvs());

describe('proxiesFor', () => {
  function stub(noProxy = ''): void {
    for (const name of PROXY_VARIABLES) vi.stubEnv(name, '');
    vi.stubEnv('HTTPS_PROXY', 'http://proxy:3128');
    vi.stubEnv('NO_PROXY', noProxy);
  }

  it('falls back to the proxy variables only when none is configured', () => {
    stub();
    expect(proxiesFor(config(), 'https://s3.example.com').https).toBe('http://proxy:3128');
    expect(proxiesFor(config(), 'http://s3.example.com').http).toBe('');
    const own = config({ PROXIES: { http: '', https: 'http://own:1' } });
    expect(proxiesFor(own, 'https://s3.example.com').https).toBe('http://own:1');
  });

  it.each(['*', 'example.com', '.example.com', 's3.example.com:9000'])('bypasses the proxy for NO_PROXY %s', (noProxy) => {
    stub(noProxy);
    expect(proxiesFor(config(), 'https://s3.example.com:9000').https).toBe('');
  });
});

describe('AWS fallbacks', () => {
  it('reads the CA bundle and region variables', () => {
    vi.stubEnv('AWS_CA_BUNDLE', '/etc/ca.pem');
    vi.stubEnv('AWS_REGION', '');
    vi.stubEnv('AWS_DEFAULT_REGION', 'eu-west-1');

    expect(caBundle(config())).toBe('/etc/ca.pem');
    expect(caBundle(config({ CA_BUNDLE: '/own.pem' }))).toBe('/own.pem');
    expect(regionOf(config())).toBe('eu-west-1');
    expect(regionOf(config({ REGION: 'ap-south-1' }))).toBe('ap-south-1');
  });

  it.each([
    ['auto', 'http://localhost:9000', true],
    ['auto', 'https://s3.eu-west-1.amazonaws.com', false],
    ['auto', 'https://s3.cn-north-1.amazonaws.com.cn', false],
    ['path', 'https://s3.amazonaws.com', true],
    ['virtual', 'http://localhost:9000', false],
  ] as const)('addresses %s buckets at %s with path style %s', (style, endpoint, expected) => {
    expect(usesPathStyle(config({ ADDRESSING_STYLE: style }), endpoint)).toBe(expected);
  });
});

describe('MinioConfigSection', () => {
  it.each<Record<string, string>>([{ MINIO__ACCESS_KEY: 'a' }, { MINIO__SECRET_KEY: 's' }])('rejects half a key pair %o', (env) => {
    expect(() => load(env)).toThrow(ConfigError);
  });

  it('reads the forwarding switch from the environment', () => {
    const loaded = load({ MINIO__PROXIES_CONFIG__proxy_use_forwarding_for_https: 'true' });
    expect(loaded.PROXIES_CONFIG.proxy_use_forwarding_for_https).toBe(true);
  });

  it('opens connections with the configured idle time before the first probe', () => {
    const probing = buildClient(config({ TCP_KEEPALIVE: true, TCP_KEEPALIVE_IDLE: 60 }));
    expect([probing.http.keepAliveMsecs, probing.https.keepAliveMsecs]).toEqual([60_000, 60_000]);
    expect(buildClient(config({ TCP_KEEPALIVE: true })).http.keepAliveMsecs).toBeUndefined();
    expect(buildClient(config({ TCP_KEEPALIVE_IDLE: 60 })).http.keepAliveMsecs).toBeUndefined();
  });

  it('forwards HTTPS requests to an HTTPS proxy when asked', () => {
    const forwarding = config({
      ENDPOINT: 'https://s3.example.com',
      PROXIES: { http: '', https: 'https://proxy:3128' },
      PROXIES_CONFIG: { proxy_ca_bundle: '', proxy_client_cert: '', proxy_use_forwarding_for_https: true },
    });
    expect(buildClient(forwarding).options.endpoint).toBe('https://s3.example.com');
  });
});
