---
title: Decorators
description: API reference for the retry, timeout, timing, cache, singleton, deprecation and public route decorators.
---

# Decorators

Import from `@archinest/core`. The Redis cache decorators are in [Redis](../adapters/redis.md#cache), tracing decorators in [Observability](../observability.md#tracing) and `@Transactional()` in [Base SQL](../adapters/base.md#transactions).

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

## Public routes

`@Public()` marks a controller or a handler that needs no authentication. The [Keycloak guards](../adapters/keycloak.md)
honour it, and a guard of your own reads it with `reflector.getAllAndOverride(PublicMetadata, [handler, controller])`.

--8<-- "core/helpers/decorators/public.decorator.md"
