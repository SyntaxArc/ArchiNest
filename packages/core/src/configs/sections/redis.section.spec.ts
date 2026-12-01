import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { ConfigError, buildConfig } from '../env-loader.js';
import { RedisConfigSection, RedisMode } from './redis.section.js';

class AppConfig extends BaseConfig {}

describe('RedisConfigSection', () => {
  it('has ArchiPy compatible defaults', () => {
    const section = new RedisConfigSection();

    expect(section.MODE).toBe(RedisMode.Standalone);
    expect(section.HOST).toBe('localhost');
    expect(section.PORT).toBe(6379);
    expect(section.DATABASE).toBe(0);
    expect(section.PROTOCOL).toBe(3);
    expect(section.SOCKET_CONNECT_TIMEOUT).toBe(5);
    expect(section.CLUSTER_READ_FROM_REPLICAS).toBe(true);
    expect(section.SENTINEL_SOCKET_TIMEOUT).toBe(0.1);
    expect(section.validate()).toEqual([]);
  });

  it('plugs into BaseConfig and reads REDIS__ variables', () => {
    const config = buildConfig(AppConfig, {
      REDIS__HOST: 'cache.internal',
      REDIS__PORT: '6380',
      REDIS__DATABASE: '2',
      REDIS__PASSWORD: 's3cret',
      REDIS__SSL: 'true',
      REDIS__SSL_CHECK_HOSTNAME: 'false',
      REDIS__CLUSTER_NODES: 'a:7000, b:7001',
      REDIS__SOCKET_TIMEOUT: '2.5',
    });

    expect(config.REDIS.HOST).toBe('cache.internal');
    expect(config.REDIS.PORT).toBe(6380);
    expect(config.REDIS.DATABASE).toBe(2);
    expect(config.REDIS.PASSWORD).toBe('s3cret');
    expect(config.REDIS.SSL).toBe(true);
    expect(config.REDIS.SSL_CHECK_HOSTNAME).toBe(false);
    expect(config.REDIS.CLUSTER_NODES).toEqual(['a:7000', 'b:7001']);
    expect(config.REDIS.SOCKET_TIMEOUT).toBe(2.5);
  });

  it('hides secrets from serialization and inspection', () => {
    const config = buildConfig(AppConfig, {
      REDIS__PASSWORD: 'topsecret',
      REDIS__SENTINEL_PASSWORD: 'sentinelsecret',
    });

    expect(config.REDIS.PASSWORD).toBe('topsecret');
    expect(config.REDIS.SENTINEL_PASSWORD).toBe('sentinelsecret');
    expect(JSON.stringify(config)).not.toContain('topsecret');
    expect(JSON.stringify(config)).not.toContain('sentinelsecret');
    expect(inspect(config.REDIS)).not.toContain('topsecret');
    expect(Object.keys(config.REDIS)).not.toContain('PASSWORD');
  });

  it('reports every invalid value through ConfigError', () => {
    const attempt = (): AppConfig =>
      buildConfig(AppConfig, {
        REDIS__PORT: '70000',
        REDIS__DATABASE: '-1',
        REDIS__PROTOCOL: '4',
        REDIS__SOCKET_TIMEOUT: '0',
        REDIS__MODE: 'RING',
      });

    expect(attempt).toThrow(ConfigError);
    try {
      attempt();
    } catch (error) {
      const issues = (error as ConfigError).issues;
      expect(issues).toContain('REDIS__PORT must be an integer between 1 and 65535');
      expect(issues).toContain('REDIS__DATABASE must be a non-negative integer');
      expect(issues).toContain('REDIS__PROTOCOL must be 2 or 3');
      expect(issues).toContain('REDIS__SOCKET_TIMEOUT must be greater than 0');
      expect(issues.some((issue) => issue.startsWith('REDIS__MODE must be one of'))).toBe(true);
    }
  });

  it('requires nodes in cluster mode and validates their addresses', () => {
    const section = new RedisConfigSection();
    section.MODE = RedisMode.Cluster;
    expect(section.validate()).toContain('REDIS__CLUSTER_NODES is required in CLUSTER mode');

    section.CLUSTER_NODES = ['host-a', 'host-b:7001', ':7002', 'host-c:abc', 'host-d:99999'];
    const issues = section.validate();

    expect(issues).toHaveLength(3);
    expect(issues.join('\n')).toContain('":7002" has no host');
    expect(issues.join('\n')).toContain('"host-c:abc" has an invalid port');
    expect(issues.join('\n')).toContain('"host-d:99999" has an invalid port');
  });

  it('requires nodes with ports and a service name in sentinel mode', () => {
    const section = new RedisConfigSection();
    section.MODE = RedisMode.Sentinel;
    expect(section.validate()).toHaveLength(1);

    section.SENTINEL_NODES = ['s1:26379', 's2'];
    section.SENTINEL_SERVICE_NAME = 'mymaster';
    expect(section.validate()).toEqual(['REDIS__SENTINEL_NODES entry "s2" must be host:port']);

    section.SENTINEL_NODES = ['s1:26379'];
    expect(section.validate()).toEqual([]);
  });

  it('requires a host in standalone mode', () => {
    const section = new RedisConfigSection();
    section.HOST = '';

    expect(section.validate()).toEqual(['REDIS__HOST is required in STANDALONE mode']);
  });

  it('validates TLS settings', () => {
    const section = new RedisConfigSection();
    section.SSL_CERTFILE = '/certs/client.pem';
    expect(section.validate()).toEqual(
      expect.arrayContaining([
        'REDIS__SSL_CERTFILE and REDIS__SSL_KEYFILE must be set together',
        'REDIS__SSL_CA_CERTS and REDIS__SSL_CERTFILE require REDIS__SSL=true',
      ]),
    );

    section.SSL = true;
    section.SSL_KEYFILE = '/certs/client.key';
    expect(section.validate()).toEqual([]);
  });
});
