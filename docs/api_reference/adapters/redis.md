---
title: Redis
description: API reference for RedisModule, the resource ports, cache helpers, locks and rate limiting.
---

# Redis

Import from `@archinest/redis`. The port is split by data type. `RedisAdapter` and `RedisMock` implement the same contract.

[Tutorial](../../tutorials/adapters/redis.md) · [`RedisConfigSection`](../configs.md#core.RedisConfigSection)

## Module

--8<-- "redis/redis.module.md"

## Ports

`RedisPort` has every command of the resource ports below as a method of its own. `RedisDataCommands` is the part a
transaction can run: the commands of every data type, and `publish`. A `RedisWatchScope` runs them on the watched
connection. A `RedisPipeline` queues them: each call returns the pipeline, and `exec()` returns the replies.

--8<-- "redis/ports.md"

## Resources

--8<-- "redis/resources.md"

## Adapters

--8<-- "redis/adapters.md"

--8<-- "redis/client-cache.md"

--8<-- "redis/internal/command-routing.md"

## Watched transactions

`RedisPort.watch` raises this error when a watched key changed. See
[Pipelines and transactions](../../tutorials/adapters/redis.md#pipelines-and-transactions).

--8<-- "redis/pipeline.md"

## Mocks

In-memory implementation with a controllable clock.

--8<-- "redis/mocks.md"

## Cache

Cache-aside service and method decorators. See [Caching](../../tutorials/cache.md).

--8<-- "redis/cache.md"

## Locks

--8<-- "redis/lock.md"

## Rate limiting

See [Interceptors](../../tutorials/helpers/interceptors.md).

--8<-- "redis/rate-limit.md"
