export { RedisConfigSection, RedisMode } from './config/redis.section.js';
export { RedisAdapter } from './adapters/redis.adapter.js';
export { buildRedisOptions, buildRetryStrategy, buildTlsOptions, createRedisClients } from './adapters/redis-client.factory.js';
export type { RedisClients } from './adapters/redis-client.factory.js';
export { RedisPort } from './ports/redis.port.js';
export type {
  ClusterNodeInfo,
  ClusterSlotRange,
  IncrExOptions,
  IncrExResult,
  PubSubHandler,
  RedisHealthDetail,
  RedisHealthResult,
  RedisHealthStatus,
  RedisPipeline,
  RedisSubscription,
  RedisValue,
  ScanOptions,
  ScanPage,
  ScoredMember,
  SetOptions,
  TypeName,
  ZAddOptions,
  ZAggregate,
  ZBound,
  ZCombineOptions,
  ZRangeOptions,
  ZRangeResult,
} from './ports/redis.port.js';
export { RedisMock } from './mocks/redis.mock.js';
export type { RedisMockOptions } from './mocks/redis.mock.js';
export {
  CacheAuthenticationError,
  CacheError,
  CacheTimeoutError,
  CacheUnavailableError,
  CacheWrongTypeError,
  LockNotAcquiredError,
  RateLimitExceededError,
} from './errors/cache.errors.js';
export { describeError, toCacheError } from './errors/redis-error.mapper.js';
