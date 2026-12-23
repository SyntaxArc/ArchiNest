import { setTimeout as sleep } from 'node:timers/promises';
import { ClusterConnectionPool, SniffingTransport, errors } from '@elastic/elasticsearch';
import type { Transport, TransportRequestOptions, TransportRequestParams } from '@elastic/elasticsearch';
import type { ElasticsearchConfigSection } from '@archinest/core';

type Request = (params: TransportRequestParams, options?: TransportRequestOptions) => Promise<unknown>;

function isRetriable(error: unknown, config: ElasticsearchConfigSection): boolean {
  if (error instanceof errors.ResponseError) return config.RETRY.ON_STATUS.includes(error.meta.statusCode ?? 0);
  if (error instanceof errors.TimeoutError) return config.RETRY.ON_TIMEOUT;
  return error instanceof errors.ConnectionError;
}

function retryDelayMs(config: ElasticsearchConfigSection, attempt: number): number {
  const base = config.RETRY.BACKOFF_BASE;
  if (base === undefined) return 0;
  const ceiling = Math.min(config.RETRY.effectiveBackoffCap ?? base, base * 2 ** attempt);
  return Math.random() * ceiling * 1000;
}

export function configuredTransport(config: ElasticsearchConfigSection): typeof Transport {
  class ConfiguredTransport extends SniffingTransport {}
  const send = Reflect.get(SniffingTransport.prototype, 'request') as Request;
  const request = async function (
    this: SniffingTransport,
    params: TransportRequestParams,
    options: TransportRequestOptions = {},
  ): Promise<unknown> {
    const retries = options.maxRetries ?? config.RETRY.MAX_RETRIES;
    const ignore = [...(options.ignore ?? []), ...config.IGNORE_STATUS];
    const attemptOptions = { ...options, maxRetries: 0, retryOnTimeout: false, ...(ignore.length > 0 ? { ignore } : {}) };
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await send.call(this, params, attemptOptions);
      } catch (error) {
        if (attempt >= retries || !isRetriable(error, config)) throw error;
        await sleep(retryDelayMs(config, attempt));
      }
    }
  };
  Reflect.set(ConfiguredTransport.prototype, 'request', request);
  return ConfiguredTransport;
}

export function configuredConnectionPool(config: ElasticsearchConfigSection): typeof ClusterConnectionPool {
  const factor = config.DEAD_NODE_BACKOFF_FACTOR;
  const cutoff = factor > 0 ? Math.max(0, Math.floor(Math.log2(config.MAX_DEAD_NODE_BACKOFF / factor))) : 0;
  return class ConfiguredConnectionPool extends ClusterConnectionPool {
    constructor(...args: ConstructorParameters<typeof ClusterConnectionPool>) {
      super(...args);
      this.resurrectTimeout = factor * 1000;
      this.resurrectTimeoutCutoff = Number.isFinite(cutoff) ? cutoff : 0;
    }
  };
}
