---
title: Interceptor Tutorials
description: Use the HTTP and gRPC interceptors of ArchiNest and limit how often callers may call a route or a method.
---

# Interceptor Tutorials

A Nest interceptor wraps a handler. ArchiNest keeps each one in the package whose library it uses.

| Interceptor | Package | Transport | How it is installed |
| --- | --- | --- | --- |
| `SseErrorInterceptor` | `@archinest/core` | HTTP | By `AppUtils.createHttpApp` |
| `RateLimitInterceptor` | `@archinest/redis` | HTTP | By you |
| `TracingInterceptor`, `HttpMetricsInterceptor` | `@archinest/observability` | HTTP | By `ObservabilityModule` |
| `GrpcServerInterceptor` | `@archinest/grpc` | gRPC server | By you |
| `GrpcClientInterceptor` | `@archinest/grpc` | gRPC client | By you |

For tracing and metrics, see [Observability](../observability.md).

## Installation

```bash
npm install @archinest/core @archinest/redis @nestjs/common @nestjs/core @nestjs/platform-express reflect-metadata rxjs
npm install @archinest/grpc @nestjs/microservices
```

## HTTP rate limiting

[`RateLimitInterceptor`](../../api_reference/adapters/redis.md#redis.RateLimitInterceptor) counts calls in Redis.
`@RateLimit` declares the windows of a route. A call over the limit ends with `RateLimitExceededError`, status 429,
and the response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` and `Retry-After`. It
needs Redis 6.0 or later.

The example uses the in-memory Redis of `RedisModule.forTesting()`, so it runs without a server.

```ts
import 'reflect-metadata';
import { Controller, Get, Module, UseInterceptors } from '@nestjs/common';
import { AppUtils, BaseConfig, LanguageType } from '@archinest/core';
import { RateLimit, RateLimitInterceptor, RedisModule, perMinute } from '@archinest/redis';

@Controller('quotes')
@UseInterceptors(RateLimitInterceptor)
class QuoteController {
  @Get()
  @RateLimit(perMinute(2))
  quote(): { price: number } {
    return { price: 42 };
  }
}

@Module({ imports: [RedisModule.forTesting()], controllers: [QuoteController] })
class QuoteModule {}

class AppConfig extends BaseConfig {}

const config = new AppConfig();
config.APP.LANGUAGE = LanguageType.En;

const app = await AppUtils.createHttpApp(QuoteModule, config, { nest: { logger: false } });
await app.listen(0, '127.0.0.1');

for (let call = 1; call <= 3; call += 1) {
  const response = await fetch(`${await app.getUrl()}/quotes`);
  console.log(response.status, response.headers.get('x-ratelimit-remaining'));
}
await app.close();
```

```text title="Output"
200 1
200 0
429 0
```

The caller is the `id`, `sub` or `userId` of `request.user`, and otherwise the client address. `X-Forwarded-For` is
read only when the peer is listed in `trustedProxies`. When Redis is unreachable the call is allowed, unless the
limiter is configured with `failClosed`. Options, key names and use outside HTTP are described in
[Redis](../adapters/redis.md).

## gRPC server interceptors

Extend [`GrpcServerInterceptor`](../../api_reference/grpc.md#grpc.GrpcServerInterceptor) to work with each call. It
gives you the call (path, peer, metadata, request) and the parsed method name, and it passes other transports on.

```ts
import { Injectable, Logger } from '@nestjs/common';
import type { CallHandler } from '@nestjs/common';
import { GrpcServerInterceptor, parsePeer } from '@archinest/grpc';
import type { GrpcCall, GrpcMethodName } from '@archinest/grpc';
import type { Observable } from 'rxjs';

@Injectable()
export class CallLogInterceptor extends GrpcServerInterceptor {
  private readonly logger = new Logger(CallLogInterceptor.name);

  protected interceptCall(call: GrpcCall, next: CallHandler, method: GrpcMethodName): Observable<unknown> {
    this.logger.log(`${method.service}/${method.method ?? ''} from ${parsePeer(call.peer)}`);
    return next.handle();
  }
}
```

Pass it to `createGrpcApp` with `interceptors: [new CallLogInterceptor()]`.

## gRPC client interceptors

[`GrpcClientInterceptor`](../../api_reference/grpc.md#grpc.GrpcClientInterceptor) can change the metadata, the
deadline, the call credentials and `waitForReady` of every outgoing call, and `intercept` may be async. Override
`interceptRequest`, `interceptResponse` and `interceptStatus` to see or replace each request, each response and the
final status; an error thrown by one of them ends the call. `asInterceptor()` turns it into an interceptor of
`@grpc/grpc-js`.

```ts
import { GrpcClientInterceptor, grpcClientOptions } from '@archinest/grpc';
import type { ClientCallDetails } from '@archinest/grpc';
import { GrpcConfigSection } from '@archinest/core';

export class TenantInterceptor extends GrpcClientInterceptor {
  intercept(details: ClientCallDetails): ClientCallDetails {
    details.metadata.set('x-tenant', 'acme');
    details.timeoutSeconds ??= 5;
    return details;
  }
}

export const ordersClient = grpcClientOptions(
  {
    url: 'orders.example.com:8100',
    package: 'orders.v1',
    protoPath: 'proto/orders.proto',
    interceptors: [new TenantInterceptor().asInterceptor()],
  },
  new GrpcConfigSection(),
);
```

## gRPC rate limiting

Declare windows with `@GrpcRateLimit` and turn the limiter on with `GRPC_RATE_LIMIT__IS_ENABLED=true`. It is a guard,
not an interceptor, and it is described in [gRPC](../grpc.md).

## See also

- [Interceptor reference](../../api_reference/helpers/interceptors.md)
- [gRPC](../grpc.md)
- [Redis](../adapters/redis.md)
- [Error handling](../error_handling.md)
