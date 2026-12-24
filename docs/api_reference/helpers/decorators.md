---
title: Decorators
description: API reference for the retry, timeout, timing, cache, singleton and deprecation decorators.
---

# Decorators

Import from `@archinest/core`. The Redis cache decorators are in [Redis](../adapters/redis.md#cache), tracing decorators in [Observability](../observability.md#tracing) and `@Transactional()` in [Base SQL](../adapters/base.md#unit-of-work).

[Decorator examples](../../tutorials/helpers/decorators.md)

## Cache

Results kept in process. See [Caching](../../tutorials/cache.md).

--8<-- "core/helpers/decorators/ttl-cache.decorator.md"

## Retry

--8<-- "core/helpers/decorators/retry.decorator.md"

## Timeout

--8<-- "core/helpers/decorators/timeout.decorator.md"

## Timing

--8<-- "core/helpers/decorators/timing.decorator.md"

## Singleton

--8<-- "core/helpers/decorators/singleton.decorator.md"

## Deprecation

--8<-- "core/helpers/decorators/deprecation.decorators.md"
