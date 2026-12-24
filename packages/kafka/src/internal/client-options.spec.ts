import { describe, expect, it } from 'vitest';
import { ConfigurationError, KafkaConfigSection } from '@archinest/core';
import { baseOptions, consumerOptions, producerOptions, transactionTimeoutMs } from './client-options.js';

describe('client options', () => {
  it('lets the socket timeout override the request timeout', () => {
    const config = new KafkaConfigSection();
    expect(baseOptions(config).requestTimeout).toBe(30_000);
    config.SOCKET_TIMEOUT_MS = 1000;
    expect(baseOptions(config).requestTimeout).toBe(1000);
  });

  it('translates acknowledgements and isolation', () => {
    const config = new KafkaConfigSection();
    config.ISOLATION_LEVEL = 'read_committed';
    expect(producerOptions(config).acks).toBe(-1);
    expect(consumerOptions(config, 'group')).toMatchObject({ isolationLevel: 1, autocommit: false });
  });

  it('never gives a transaction less time than a delivery', () => {
    const config = new KafkaConfigSection();
    expect(transactionTimeoutMs(config)).toBe(120_000);
    config.DELIVERY_TIMEOUT_MS = 1000;
    expect(transactionTimeoutMs(config)).toBe(60_000);
  });

  it('sends the transaction timeout to the broker for a transactional producer', () => {
    const config = Object.assign(new KafkaConfigSection(), { TRANSACTIONAL_ID: 'orders-1', ENABLE_IDEMPOTENCE: true });
    expect(producerOptions(config).timeout).toBe(120_000);
    config.TRANSACTION_TIMEOUT_MS = 900_000;
    expect(producerOptions(config).timeout).toBe(900_000);
    expect(producerOptions(new KafkaConfigSection()).timeout).toBeUndefined();
  });

  it('rejects an unknown SASL mechanism', () => {
    const config = new KafkaConfigSection();
    config.SECURITY_PROTOCOL = 'SASL_SSL';
    config.SASL.MECHANISM = 'NTLM';
    expect(() => baseOptions(config)).toThrow(ConfigurationError);
  });

  it('caps the retry delay at RECONNECT_BACKOFF_MAX_MS', () => {
    const config = new KafkaConfigSection();
    config.RECONNECT_BACKOFF_MAX_MS = 250;
    const delayOf = baseOptions(config).retryDelay as (client: unknown, operation: string, attempt: number) => number;

    expect([1, 2, 3].map((attempt) => delayOf(undefined, 'produce', attempt))).toEqual([100, 200, 250]);
  });
});
