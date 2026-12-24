import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Cluster, Redis } from 'ioredis';
import { afterEach, describe, expect, it } from 'vitest';
import { RedisConfigSection, RedisMode } from '@archinest/core';
import { buildRedisOptions, buildRetryStrategy, buildTlsOptions, createRedisClients } from './connection.js';

const created: (Redis | Cluster)[] = [];

function track<T extends { writer: Redis | Cluster; reader: Redis | Cluster }>(clients: T): T {
  created.push(clients.writer, clients.reader);
  return clients;
}

afterEach(() => {
  for (const client of created.splice(0)) client.disconnect();
});

describe('buildRedisOptions', () => {
  it('translates seconds into milliseconds and omits empty credentials', () => {
    const config = new RedisConfigSection();
    config.SOCKET_CONNECT_TIMEOUT = 2.5;
    config.SOCKET_TIMEOUT = 1.5;

    const options = buildRedisOptions(config);

    expect(options.connectTimeout).toBe(2500);
    expect(options.commandTimeout).toBe(1500);
    expect(options.username).toBeUndefined();
    expect(options.password).toBeUndefined();
    expect(options.connectionName).toBeUndefined();
    expect(options.protocol).toBe(3);
    expect(options.lazyConnect).toBe(true);
    expect(options.maxRetriesPerRequest).toBeUndefined();
    expect(options.retryStrategy).toBeUndefined();
  });

  it('passes credentials, client name and protocol', () => {
    const config = new RedisConfigSection();
    config.USERNAME = 'app';
    config.PASSWORD = 'pw';
    config.CLIENT_NAME = 'orders';
    config.PROTOCOL = 2;
    config.ENABLE_OFFLINE_QUEUE = false;
    config.ENABLE_AUTO_PIPELINING = true;

    expect(buildRedisOptions(config)).toMatchObject({
      username: 'app',
      password: 'pw',
      connectionName: 'orders',
      protocol: 2,
      enableOfflineQueue: false,
      enableAutoPipelining: true,
    });
  });

  it('builds a capped exponential backoff when retries are configured', () => {
    const config = new RedisConfigSection();
    config.RETRY.ATTEMPTS = 3;
    config.RETRY.BACKOFF_BASE = 0.01;
    config.RETRY.BACKOFF_CAP = 0.05;

    const options = buildRedisOptions(config);
    const strategy = buildRetryStrategy(config) as (times: number) => number;

    expect(options.maxRetriesPerRequest).toBe(3);
    expect(strategy(1)).toBe(10);
    expect(strategy(2)).toBe(20);
    expect(strategy(3)).toBe(40);
    expect(strategy(4)).toBe(50);
    expect(strategy(10)).toBe(50);
  });
});

describe('buildTlsOptions', () => {
  it('is undefined without SSL', () => {
    expect(buildTlsOptions(new RedisConfigSection())).toBeUndefined();
  });

  it('loads certificates and can skip hostname verification', () => {
    const directory = mkdtempSync(join(tmpdir(), 'redis-tls-'));
    try {
      writeFileSync(join(directory, 'ca.pem'), 'CA');
      writeFileSync(join(directory, 'client.pem'), 'CERT');
      writeFileSync(join(directory, 'client.key'), 'KEY');
      const config = new RedisConfigSection();
      config.TLS.IS_ENABLED = true;
      config.TLS.CA_CERTS = join(directory, 'ca.pem');
      config.TLS.CERTFILE = join(directory, 'client.pem');
      config.TLS.KEYFILE = join(directory, 'client.key');
      config.TLS.CHECK_HOSTNAME = false;

      const tls = buildTlsOptions(config);

      expect(tls?.rejectUnauthorized).toBe(true);
      expect(tls?.ca?.toString()).toBe('CA');
      expect(tls?.cert?.toString()).toBe('CERT');
      expect(Buffer.from(tls?.key as Buffer).toString()).toBe('KEY');
      expect(tls?.checkServerIdentity?.('host', {} as never)).toBeUndefined();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('verifies the hostname by default', () => {
    const config = new RedisConfigSection();
    config.TLS.IS_ENABLED = true;

    expect(buildTlsOptions(config)?.checkServerIdentity).toBeUndefined();
  });
});

describe('createRedisClients', () => {
  it('creates one lazy client for standalone mode', () => {
    const config = new RedisConfigSection();
    config.MASTER_HOST = 'cache.internal';
    config.PORT = 6390;
    config.DATABASE = 4;

    const { writer, reader } = track(createRedisClients(config));

    expect(writer).toBeInstanceOf(Redis);
    expect(reader).toBe(writer);
    expect((writer as Redis).status).toBe('wait');
    expect((writer as Redis).options).toMatchObject({ host: 'cache.internal', port: 6390, db: 4 });
  });

  it('creates a separate reader when a replica host is set', () => {
    const config = new RedisConfigSection();
    config.SLAVE_HOST = 'replica.internal';

    const { writer, reader } = track(createRedisClients(config));

    expect(reader).not.toBe(writer);
    expect((reader as Redis).options.host).toBe('replica.internal');
  });

  it('creates master and replica clients through sentinel', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Sentinel;
    config.SENTINEL.NODES = ['s1:26379', 's2'];
    config.SENTINEL.SERVICE_NAME = 'mymaster';
    config.SENTINEL.PASSWORD = 'sp';
    config.SENTINEL.USERNAME = 'su';
    config.SENTINEL.SOCKET_TIMEOUT = 0.2;
    config.DATABASE = 1;

    const { writer, reader } = track(createRedisClients(config));

    expect((writer as Redis).options).toMatchObject({
      name: 'mymaster',
      role: 'master',
      db: 1,
      sentinelPassword: 'sp',
      sentinelUsername: 'su',
      sentinelCommandTimeout: 200,
    });
    expect((writer as Redis).options.sentinels).toEqual([
      { host: 's1', port: 26379 },
      { host: 's2', port: 26379 },
    ]);
    expect((reader as Redis).options.role).toBe('slave');
  });

  it('creates a cluster client with replica reads', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    config.CLUSTER.NODES = ['n1:7000', 'n2'];
    config.PORT = 7100;
    config.PASSWORD = 'pw';
    config.DATABASE = 3;

    const { writer, reader } = track(createRedisClients(config));

    expect(writer).toBeInstanceOf(Cluster);
    expect(reader).toBe(writer);
    const options = (writer as Cluster).options;
    expect(options.scaleReads).toBe('all');
    expect(options.lazyConnect).toBe(true);
    expect(options.redisOptions).toMatchObject({ password: 'pw' });
    expect(options.redisOptions).not.toHaveProperty('db');
  });

  it('can restrict a cluster to master reads', () => {
    const config = new RedisConfigSection();
    config.MODE = RedisMode.Cluster;
    config.CLUSTER.NODES = ['n1:7000'];
    config.CLUSTER.READ_FROM_REPLICAS = false;

    const { writer } = track(createRedisClients(config));

    expect((writer as Cluster).options.scaleReads).toBe('master');
  });
});
