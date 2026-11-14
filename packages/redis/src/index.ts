export { RedisConfigSection, RedisMode } from './config/redis.section.js';
export { RedisModule } from './redis.module.js';
export type { RedisModuleAsyncOptions, RedisModuleOptions, RedisTestingOptions } from './redis.module.js';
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
export { buildCacheKey, cacheKeyBuilder, stableStringify } from './cache/cache-key.js';
export type { CacheKeyBuilder, CacheKeyOptions } from './cache/cache-key.js';
export { CacheService, jsonSerializer } from './cache/cache.service.js';
export type { CacheSerializer, CacheServiceOptions, GetOrSetOptions } from './cache/cache.service.js';
export { CacheEvict, CachePut, Cacheable } from './cache/cache.decorators.js';
export type { CacheEvictOptions, CacheableOptions } from './cache/cache.decorators.js';
export { TtlCache, clearTtlCache, ttlCacheSize } from './cache/ttl-cache.decorator.js';
export type { TtlCacheOptions } from './cache/ttl-cache.decorator.js';
export { DistributedLock, LockHandle } from './lock/distributed-lock.js';
export type { AcquireOptions, DistributedLockOptions } from './lock/distributed-lock.js';
export { WithLock } from './lock/with-lock.decorator.js';
export type { WithLockOptions } from './lock/with-lock.decorator.js';
export { perDay, perHour, perMinute, perSecond, rateLimitWindow } from './rate-limit/rate-limit-window.js';
export type { RateLimitWindow, RateLimitWindowInput } from './rate-limit/rate-limit-window.js';
export { RateLimiter } from './rate-limit/rate-limiter.js';
export type { ConsumeOptions, RateLimitResult, RateLimiterOptions } from './rate-limit/rate-limiter.js';
export { RateLimit, SkipRateLimit } from './rate-limit/rate-limit.decorator.js';
export type {
  RateLimitDecoratorOptions,
  RateLimitMetadata,
  RateLimitRequestContext,
} from './rate-limit/rate-limit.decorator.js';
export { RateLimitInterceptor } from './rate-limit/rate-limit.interceptor.js';
export type { RateLimitInterceptorOptions } from './rate-limit/rate-limit.interceptor.js';
export { keySlot } from './internal/key-slot.js';
