---
title: Interceptors
description: Where the HTTP and gRPC interceptors of ArchiNest live.
---

# Interceptors

Interceptors belong to the package whose library they use.

| Interceptor | Package | Reference |
| --- | --- | --- |
| `RateLimitInterceptor` | `@archinest/redis` | [Rate limiting](../adapters/redis.md#rate-limiting) |
| `TracingInterceptor` | `@archinest/observability` | [Tracing](../observability.md#tracing) |
| `HttpMetricsInterceptor` | `@archinest/observability` | [Metrics](../observability.md#metrics) |
| `SseErrorInterceptor` | `@archinest/core` | [Exception filters](errors.md#exception-filters) |
| `GrpcServerInterceptor`, `GrpcClientInterceptor` | `@archinest/grpc` | [gRPC interceptors](../grpc.md#interceptors) |

[Interceptor examples](../../tutorials/helpers/interceptors.md)
