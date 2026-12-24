import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { ConfigError } from '../config-error.js';
import { RedisConfigSection, RedisMode } from './redis.section.js';

const load = (env: Record<string, string>): RedisConfigSection => BaseConfig.load({ env }).REDIS;

describe('RedisConfigSection', () => {
  it('has the defaults of ArchiPy', () => {
    const section = new RedisConfigSection();

    expect(section).toMatchObject({ MODE: RedisMode.Standalone, MASTER_HOST: 'localhost', PORT: 6379, DATABASE: 0, PROTOCOL: 3 });
    expect(section.SOCKET_CONNECT_TIMEOUT).toBe(5);
    expect(section.HEALTH_CHECK_INTERVAL).toBe(10);
    expect(section.CLUSTER.READ_FROM_REPLICAS).toBe(true);
    expect(section.SENTINEL.SOCKET_TIMEOUT).toBe(0.1);
    expect(section.RETRY).toMatchObject({ ATTEMPTS: undefined, BACKOFF_BASE: 0.008, BACKOFF_CAP: 0.512, ON_TIMEOUT: false });
    expect(section.validate()).toEqual([]);
  });

  it('is filled from REDIS__ variables', () => {
    const section = load({
      REDIS__MASTER_HOST: 'cache.internal',
      REDIS__PORT: '6380',
      REDIS__DATABASE: '2',
      REDIS__PASSWORD: 's3cret',
      REDIS__TLS__IS_ENABLED: 'true',
      REDIS__TLS__CHECK_HOSTNAME: 'false',
      REDIS__CLUSTER__NODES: 'a:7000, b:7001',
      REDIS__SOCKET_TIMEOUT: '2.5',
      REDIS__RETRY__ATTEMPTS: '0',
      REDIS__SOCKET_KEEPALIVE: 'true',
    });

    expect(section).toMatchObject({ MASTER_HOST: 'cache.internal', PORT: 6380, DATABASE: 2, SOCKET_TIMEOUT: 2.5, SOCKET_KEEPALIVE: true });
    expect(section.PASSWORD).toBe('s3cret');
    expect(section.TLS).toMatchObject({ IS_ENABLED: true, CHECK_HOSTNAME: false });
    expect(section.CLUSTER.NODES).toEqual(['a:7000', 'b:7001']);
    expect(section.RETRY.ATTEMPTS).toBe(0);
  });

  it('hides secrets from serialization and inspection', () => {
    const section = load({ REDIS__PASSWORD: 'topsecret', REDIS__SENTINEL__PASSWORD: 'sentinelsecret' });

    expect(section.PASSWORD).toBe('topsecret');
    expect(section.SENTINEL.PASSWORD).toBe('sentinelsecret');
    expect(`${JSON.stringify(section)}${inspect(section, { depth: 5 })}`).not.toMatch(/topsecret|sentinelsecret/);
    expect(Object.keys(section)).not.toContain('PASSWORD');
  });

  it('reports every invalid value through ConfigError', () => {
    const attempt = (): RedisConfigSection =>
      load({ REDIS__PORT: '70000', REDIS__DATABASE: '-1', REDIS__PROTOCOL: '4', REDIS__SOCKET_TIMEOUT: '0', REDIS__MODE: 'RING' });

    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/REDIS__PORT must be an integer between 1 and 65535/);
    expect(attempt).toThrow(/REDIS__DATABASE must be an integer of at least 0/);
    expect(attempt).toThrow(/REDIS__PROTOCOL must be 2 or 3/);
    expect(attempt).toThrow(/REDIS__SOCKET_TIMEOUT must be greater than 0/);
    expect(attempt).toThrow(/REDIS__MODE must be one of/);
  });

  it('requires nodes in cluster mode and validates their addresses', () => {
    const section = new RedisConfigSection();
    section.MODE = RedisMode.Cluster;
    expect(section.validate()).toEqual(['REDIS__CLUSTER__NODES is required in CLUSTER mode']);

    section.CLUSTER.NODES = ['host-a', 'host-b:7001', ':7002', 'host-c:abc', 'host-d:99999'];

    expect(section.validate()).toEqual([
      'REDIS__CLUSTER__NODES entry ":7002" has no host',
      'REDIS__CLUSTER__NODES entry "host-c:abc" has an invalid port',
      'REDIS__CLUSTER__NODES entry "host-d:99999" has an invalid port',
    ]);
  });

  it('requires nodes with ports and a service name in sentinel mode', () => {
    const section = new RedisConfigSection();
    section.MODE = RedisMode.Sentinel;
    expect(section.validate()).toHaveLength(1);

    section.SENTINEL.NODES = ['s1:26379', 's2'];
    section.SENTINEL.SERVICE_NAME = 'mymaster';
    expect(section.validate()).toEqual(['REDIS__SENTINEL__NODES entry "s2" must be host:port']);

    section.SENTINEL.NODES = ['s1:26379'];
    expect(section.validate()).toEqual([]);
  });

  it('requires a host or a socket in standalone mode', () => {
    const section = new RedisConfigSection();
    section.MASTER_HOST = '';
    expect(section.validate()).toEqual(['REDIS__MASTER_HOST is required in STANDALONE mode']);

    section.UNIX_SOCKET_PATH = '/run/redis.sock';
    expect(section.validate()).toEqual([]);

    section.TLS.IS_ENABLED = true;
    expect(section.validate()).toEqual(['REDIS__UNIX_SOCKET_PATH requires STANDALONE mode without TLS or REDIS__SLAVE_HOST']);
  });

  it('validates TLS settings', () => {
    const { TLS } = new RedisConfigSection();
    TLS.CERTFILE = '/certs/client.pem';
    expect(TLS.validate()).toEqual([
      'REDIS__TLS__CERTFILE and REDIS__TLS__KEYFILE must be set together',
      'REDIS__TLS__CA_CERTS and REDIS__TLS__CERTFILE require REDIS__TLS__IS_ENABLED=true',
    ]);

    Object.assign(TLS, { IS_ENABLED: true, KEYFILE: '/certs/client.key' });
    expect(TLS.validate()).toEqual([]);
  });
});
