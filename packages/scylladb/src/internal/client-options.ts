import { readFile } from 'node:fs/promises';
import type { ConnectionOptions } from 'node:tls';
import type { ClientOptions, ExecutionProfile, policies, types } from 'cassandra-driver';
import type { ScyllaDBConfigSection, ScyllaDBTlsConfigSection } from '@archinest/core';
import { driver } from './driver.js';
import { ScyllaDBRetryPolicy } from './retry.js';

export interface ScyllaDBClientOptions extends ClientOptions {
  profiles: ExecutionProfile[];
  policies: NonNullable<ClientOptions['policies']> & { retry: ScyllaDBRetryPolicy };
}

const CONSISTENCY_NAMES = {
  ONE: 'one',
  TWO: 'two',
  THREE: 'three',
  QUORUM: 'quorum',
  ALL: 'all',
  LOCAL_QUORUM: 'localQuorum',
  EACH_QUORUM: 'eachQuorum',
  LOCAL_ONE: 'localOne',
  ANY: 'any',
  SERIAL: 'serial',
  LOCAL_SERIAL: 'localSerial',
} as const;

export function consistencyOf(name: string): types.consistencies {
  return driver.types.consistencies[CONSISTENCY_NAMES[name as keyof typeof CONSISTENCY_NAMES]];
}

type TranslatorClass = new () => { translate(address: string, port: number, callback: (endpoint: string) => void): void };

function fixedAddress(address: string): policies.addressResolution.EC2MultiRegionTranslator {
  const addressResolution = driver.policies.addressResolution as unknown as { AddressTranslator: TranslatorClass };
  class FixedAddressTranslator extends addressResolution.AddressTranslator {
    override translate(_address: string, port: number, callback: (endpoint: string) => void): void {
      callback(`${address}:${port}`);
    }
  }
  return new FixedAddressTranslator() as unknown as policies.addressResolution.EC2MultiRegionTranslator;
}

function loadBalancing(config: ScyllaDBConfigSection): policies.loadBalancing.LoadBalancingPolicy {
  const { DCAwareRoundRobinPolicy, RoundRobinPolicy, TokenAwarePolicy } = driver.policies.loadBalancing;
  return new TokenAwarePolicy(config.LOCAL_DC === '' ? new RoundRobinPolicy() : new DCAwareRoundRobinPolicy(config.LOCAL_DC));
}

const NEVER_MS = 2 ** 31 - 1;

function limited(policy: policies.reconnection.ReconnectionPolicy, attempts: number): policies.reconnection.ReconnectionPolicy {
  const unlimited = policy.newSchedule.bind(policy);
  policy.newSchedule = () => {
    const schedule = unlimited();
    let made = 0;
    return { next: () => ((made += 1) > attempts ? { value: NEVER_MS, done: false } : schedule.next()) };
  };
  return policy;
}

function schedule(config: ScyllaDBConfigSection): policies.reconnection.ReconnectionPolicy | undefined {
  const { ConstantReconnectionPolicy, ExponentialReconnectionPolicy } = driver.policies.reconnection;
  const { POLICY, BASE_DELAY, MAX_DELAY } = config.RECONNECTION;
  if (POLICY === 'CONSTANT') return new ConstantReconnectionPolicy(BASE_DELAY * 1000);
  return POLICY === 'EXPONENTIAL' ? new ExponentialReconnectionPolicy(BASE_DELAY * 1000, MAX_DELAY * 1000, false) : undefined;
}

function reconnection(config: ScyllaDBConfigSection): policies.reconnection.ReconnectionPolicy | undefined {
  const policy = schedule(config);
  const { MAX_ATTEMPTS } = config.RECONNECTION;
  return policy === undefined || MAX_ATTEMPTS === undefined ? policy : limited(policy, MAX_ATTEMPTS);
}

async function tlsOptions(tls: ScyllaDBTlsConfigSection): Promise<ConnectionOptions> {
  const options: ConnectionOptions = { minVersion: 'TLSv1.2', rejectUnauthorized: tls.VERIFY_MODE !== 'CERT_NONE' };
  if (tls.CA_FILE !== '') options.ca = await readFile(tls.CA_FILE);
  if (tls.CERT_FILE !== '') options.cert = await readFile(tls.CERT_FILE);
  if (tls.KEY_FILE !== '') options.key = await readFile(tls.KEY_FILE);
  if (tls.SERVER_NAME !== '') options.servername = tls.SERVER_NAME;
  if (!tls.CHECK_HOSTNAME) options.checkServerIdentity = () => undefined;
  return options;
}

export async function buildClientOptions(config: ScyllaDBConfigSection): Promise<ScyllaDBClientOptions> {
  const balancing = loadBalancing(config);
  const retry = new ScyllaDBRetryPolicy(config.RETRY);
  const profile = new driver.ExecutionProfile('default', {
    consistency: consistencyOf(config.CONSISTENCY_LEVEL),
    readTimeout: config.REQUEST_TIMEOUT * 1000,
    loadBalancing: balancing,
    retry,
    ...(config.SERIAL_CONSISTENCY_LEVEL === '' ? {} : { serialConsistency: consistencyOf(config.SERIAL_CONSISTENCY_LEVEL) }),
  });
  const reconnect = reconnection(config);
  const { DELAY, MAX_ATTEMPTS } = config.SPECULATIVE_EXECUTION;
  const heartbeat = config.HEARTBEAT.IDLE_INTERVAL;
  return {
    contactPoints: [...config.CONTACT_POINTS],
    profiles: [profile],
    protocolOptions: { port: config.PORT, maxVersion: config.PROTOCOL_VERSION },
    socketOptions: { connectTimeout: config.CONNECT_TIMEOUT * 1000, readTimeout: config.REQUEST_TIMEOUT * 1000 },
    policies: {
      loadBalancing: balancing,
      retry,
      ...(reconnect === undefined ? {} : { reconnection: reconnect }),
      ...(DELAY === undefined
        ? {}
        : { speculativeExecution: new driver.policies.speculativeExecution.ConstantSpeculativeExecutionPolicy(DELAY * 1000, MAX_ATTEMPTS) }),
      ...(config.ADDRESS_TRANSLATION_ENABLED ? { addressResolution: fixedAddress(config.CONTACT_POINTS[0] as string) } : {}),
    },
    ...(heartbeat === undefined ? {} : { pooling: { heartBeatInterval: heartbeat * 1000 } }),
    ...(config.LOCAL_DC === '' ? {} : { localDataCenter: config.LOCAL_DC }),
    ...(config.KEYSPACE === '' ? {} : { keyspace: config.KEYSPACE }),
    ...(config.USERNAME === '' ? {} : { authProvider: new driver.auth.PlainTextAuthProvider(config.USERNAME, config.PASSWORD) }),
    ...(config.TLS.IS_ENABLED ? { sslOptions: await tlsOptions(config.TLS) } : {}),
  };
}
