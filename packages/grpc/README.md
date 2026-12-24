<!-- Generated from docs/tutorials/grpc.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/grpc

`@archinest/grpc` builds on the gRPC transport of NestJS. `createGrpcApp` starts a microservice from the `GRPC`
section and adds the error filter, and when configured, metrics and rate limiting.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/grpc/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/core @archinest/grpc @nestjs/common @nestjs/core @nestjs/microservices class-validator class-transformer reflect-metadata rxjs
npm install @archinest/keycloak
```

`@archinest/keycloak` is needed only for the guards of `@archinest/grpc/keycloak`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `GRPC__SERVE_HOST`, `GRPC__SERVE_PORT` | `[::]`, `8100` | Address of the server |
| `GRPC__SERVER_OPTIONS` | 128 MiB messages and keepalive limits | Channel options of the server, as a JSON object |
| `GRPC__STUB_OPTIONS` | 128 MiB messages and a service config | Channel options of clients, as a JSON object |
| `GRPC__STUB_COMPRESSION` | empty | `none`, `deflate` or `gzip` |
| `GRPC__SHUTDOWN_GRACE_SECONDS` | `0` | Time given to running calls when the server stops |
| `GRPC__TLS__*`, `GRPC__STUB_TLS__*` | off | TLS of the server and of clients |

A JSON value replaces the whole default object, so keep the options you still need.

## The service

The contract is a `.proto` file:

`proto/orders.proto`

```proto
syntax = "proto3";

package orders.v1;

service OrderService {
  rpc GetOrder(GetOrderRequest) returns (Order);
}

message GetOrderRequest {
  string order_id = 1;
}

message Order {
  string order_id = 1;
  string status = 2;
}
```

A gRPC controller is the transport layer. It validates the request and calls a logic class, which throws domain
errors.

`src/logics/order.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { NotFoundError } from '@archinest/core';

@Injectable()
export class OrderLogic {
  get(orderId: string): { orderId: string; status: string } {
    if (orderId !== '1') throw new NotFoundError({ resourceType: 'order', orderId });
    return { orderId, status: 'paid' };
  }
}
```

`src/controllers/order.controller.ts`

```ts
import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { IsString } from 'class-validator';
import { BaseDto } from '@archinest/core';
import { OrderLogic } from '../logics/order.logic.js';

export class GetOrderDto extends BaseDto {
  @IsString()
  orderId!: string;
}

@Controller()
export class OrderController {
  constructor(private readonly orders: OrderLogic) {}

  @GrpcMethod('OrderService', 'GetOrder')
  getOrder(request: object): { orderId: string; status: string } {
    return this.orders.get(GetOrderDto.validate(request).orderId);
  }
}
```

`createGrpcApp` does not install a validation pipe, so validate the request in the controller, with a DTO as above or
with [`BaseProtobufDto`](https://syntaxarc.github.io/ArchiNest/tutorials/models/protobuf_dtos/).

## Server setup

`src/main.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, buildConfig } from '@archinest/core';
import { createGrpcApp } from '@archinest/grpc';
import { OrderController } from './controllers/order.controller.js';
import { OrderLogic } from './logics/order.logic.js';

@Module({ controllers: [OrderController], providers: [OrderLogic] })
class AppModule {}

class AppConfig extends BaseConfig {}

const config = buildConfig(AppConfig);
const app = await createGrpcApp(AppModule, config, {
  package: 'orders.v1',
  protoPath: 'proto/orders.proto',
  errors: { language: config.APP.LANGUAGE },
});
app.enableShutdownHooks();
await app.listen();
```

[`createGrpcApp`](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/#grpc.createGrpcApp) also accepts `url`, `loader` (options of
`@grpc/proto-loader`), `serverInterceptors` (of `@grpc/grpc-js`), `interceptors` (of Nest), `rateLimit`, `metrics` and
`logger: false`. If you create the microservice yourself, `grpcServerOptions(config.GRPC, setup)` returns the options
of the transport.

## Client setup

[`grpcClientOptions`](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/#grpc.grpcClientOptions) applies the channel options, compression and
TLS of the `GRPC` section.

```ts
import { Module } from '@nestjs/common';
import { ClientsModule } from '@nestjs/microservices';
import { GrpcConfigSection } from '@archinest/core';
import { grpcClientOptions } from '@archinest/grpc';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'ORDERS',
        ...grpcClientOptions(new GrpcConfigSection(), {
          url: 'orders.example.com:8100',
          package: 'orders.v1',
          protoPath: 'proto/orders.proto',
        }),
      },
    ]),
  ],
})
export class OrdersClientModule {}
```

> **Default retries**
>
> The default service config of clients gives each call 10 seconds, waits for the server to be ready, and retries up
> to five attempts on `UNAVAILABLE`, `ABORTED` and `RESOURCE_EXHAUSTED`. Change `GRPC.STUB_OPTIONS` when a method
> is not safe to repeat.

## Error mapping

The filter turns every error into a gRPC status. The code is the `grpcStatus` of the
[error class](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/), the message is localised, and `details` travel as JSON in the `additional_data`
trailer. Errors with an HTTP status of 500 or more carry only their default message.

```ts
import { LanguageType, NotFoundError } from '@archinest/core';
import { ADDITIONAL_DATA_KEY, toGrpcStatusError } from '@archinest/grpc';

const status = toGrpcStatusError(new NotFoundError({ resourceType: 'order' }), LanguageType.En);
console.log(status.code, status.message);
console.log(status.metadata?.get(ADDITIONAL_DATA_KEY));
```

Output:

```text
5 Requested resource not found
[ '{"resourceType":"order"}' ]
```

| Thrown in a handler | Status |
| --- | --- |
| A `BaseError` | Its `grpcStatus` |
| `HttpException` 400, 401, 403 | `INVALID_ARGUMENT`, `UNAUTHENTICATED`, `PERMISSION_DENIED` |
| Errors of `class-validator` | `INVALID_ARGUMENT`; `INTERNAL` with `validationErrorsAsInternal` |
| `RpcException` with a numeric `code` | Passed through |
| Anything else | `INTERNAL` |

> **Note**
>
> Messages are English unless you pass `errors.language`, as the server above does. It may also be a function of the
> call metadata. A trailer longer than 4096 bytes is replaced by `{"truncated":true}`.

## Metrics

With `OTEL__IS_ENABLED=true` and `OTEL__METRICS_ENABLED` (on by default), `createGrpcApp` records
`rpc.server.call.duration` and `rpc.server.active_requests` through the global OpenTelemetry meter provider. Set the
provider up as described in [Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/).

## Rate limiting

Declare windows on a handler with [`@GrpcRateLimit`](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/#grpc.GrpcRateLimit). Several decorators
on one method are all enforced. Methods without it are not limited.

```ts
import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { GrpcRateLimit } from '@archinest/grpc';

@Controller()
export class SearchController {
  @GrpcMethod('OrderService', 'GetOrder')
  @GrpcRateLimit({ callsCount: 10, seconds: 1 })
  @GrpcRateLimit({ callsCount: 1000, days: 1 })
  getOrder(): object {
    return {};
  }
}
```

Set `GRPC_RATE_LIMIT__IS_ENABLED=true` and give the server a counter store. Use Redis 6.0 or later when there is more
than one instance, and `new InMemoryRateLimitStore()` for one process or for tests.

```ts
import { buildConfig, BaseConfig } from '@archinest/core';
import { createGrpcApp, redisRateLimitStore } from '@archinest/grpc';
import { RedisAdapter } from '@archinest/redis';
import { Module } from '@nestjs/common';

@Module({ controllers: [SearchController] })
class SearchModule {}

class SearchConfig extends BaseConfig {}

export async function startSearch(): Promise<void> {
  const config = buildConfig(SearchConfig);
  const app = await createGrpcApp(SearchModule, config, {
    package: 'orders.v1',
    protoPath: 'proto/orders.proto',
    rateLimit: { store: redisRateLimitStore(new RedisAdapter(config.REDIS)) },
  });
  await app.listen();
}
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `GRPC_RATE_LIMIT__KEY_PREFIX` | empty | Prefix of the keys; empty means the serve host and `RateLimit` |
| `GRPC_RATE_LIMIT__FAIL_CLOSED` | `true` | Reject calls when the store fails, and refuse to start without a store |
| `GRPC_RATE_LIMIT__SKIP_METHODS` | the health check methods | Method paths that are never limited |
| `GRPC_RATE_LIMIT__IDENTITY_FROM_ACCESS_TOKEN` | `true` | Count per subject of a valid access token |

The caller is the value of `rateLimit.identifierFn` when you pass one. Otherwise it is the subject of an access token
signed with `AUTH.JWT_SECRET_KEY` (not a Keycloak token), and otherwise the peer address. `x-forwarded-for` counts only
for peers in `rateLimit.trustedProxyHosts`. A call over the limit fails with `RESOURCE_EXHAUSTED` and
`retryAfterSeconds` in the trailer.

## Keycloak guards

[`@GrpcKeycloakAuth`](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/#grpc.GrpcKeycloakAuth) protects a controller or a method. Import
`KeycloakModule.forRoot({ config: config.KEYCLOAK })` in the application, without `registerGuards`.

```ts
import { Controller } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import { GrpcCurrentUser, GrpcKeycloakAuth } from '@archinest/grpc/keycloak';

@Controller()
export class AccountController {
  @GrpcMethod('OrderService', 'GetOrder')
  @GrpcKeycloakAuth({ requiredRoles: ['support'] })
  getOrder(@Payload() request: object, @GrpcCurrentUser('sub') subject: string): object {
    return { ...request, status: subject };
  }
}
```

| Option | Effect |
| --- | --- |
| `requiredRoles`, `allRolesRequired` | Realm roles or roles of `KEYCLOAK__CLIENT_ID`; any one unless all are required |
| `resourceAttributeName`, `resourceType`, `adminRoles` | The named request field must equal the subject, or the caller has an admin role |
| `requiredPermissions` | Every `[resource, scope]` pair must be granted by Keycloak |
| `requireOrganization` | Requires one selected organization; defaults to `KEYCLOAK__REQUIRE_ORGANIZATION` |

The token is read from the `authorization`, `auth` or `token` metadata, with or without `Bearer`. The guard verifies
it locally and then reads UserInfo on every call; set `KEYCLOAK__REMOTE_CACHE_TTL_SECONDS` to cache that. Parameters
use `@GrpcCurrentUser`, `@GrpcCurrentActor` and `@GrpcCurrentOwner`; see
[Keycloak](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/keycloak/) for actors and owners.

> **Warning**
>
> The HTTP guards of `KeycloakModule` reject every gRPC call. Do not use `registerGuards: true` in a gRPC or hybrid
> application; protect HTTP controllers with `@UseGuards(KeycloakAuthGuard, RolesGuard)` instead.

## TLS

```bash
export GRPC__TLS__IS_ENABLED=true
export GRPC__TLS__CERT_FILE=/run/tls/server.crt
export GRPC__TLS__KEY_FILE=/run/tls/server.key
export GRPC__STUB_TLS__IS_ENABLED=true
export GRPC__STUB_TLS__CA_FILE=/run/tls/ca.crt
```

For mutual TLS, set `GRPC__TLS__CA_FILE` and `GRPC__TLS__REQUIRE_CLIENT_AUTH=true` on the server, and
`GRPC__STUB_TLS__CERT_FILE` and `GRPC__STUB_TLS__KEY_FILE` on the client. Without TLS the connection is plain text.

## Streaming

A server stream returns an `Observable`. [`iterateStreamResult`](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/#grpc.iterateStreamResult)
makes one from an array, a generator, an async generator or a promise of these. Client and bidirectional streams use
`@GrpcStreamMethod` and receive an `Observable` of requests.

```ts
import { Controller } from '@nestjs/common';
import { GrpcMethod, GrpcStreamMethod } from '@nestjs/microservices';
import { iterateStreamResult } from '@archinest/grpc';
import { map } from 'rxjs';
import type { Observable } from 'rxjs';

async function* history(orderId: string): AsyncGenerator<{ orderId: string; status: string }> {
  yield { orderId, status: 'created' };
  yield { orderId, status: 'paid' };
}

@Controller()
export class HistoryController {
  @GrpcMethod('HistoryService', 'Watch')
  watch(request: { orderId: string }): Observable<{ orderId: string; status: string }> {
    return iterateStreamResult(history(request.orderId));
  }

  @GrpcStreamMethod('HistoryService', 'Track')
  track(requests: Observable<{ orderId: string }>): Observable<{ orderId: string; status: string }> {
    return requests.pipe(map(({ orderId }) => ({ orderId, status: 'tracked' })));
  }
}
```

The error filter also ends a stream with the mapped status.

## Testing

Start the server on a local port and call it with a client. With `KeycloakModule.forTesting()` the guards verify real
tokens without a Keycloak server.

```ts
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { Controller, Module } from '@nestjs/common';
import { ClientProxyFactory, GrpcMethod } from '@nestjs/microservices';
import type { ClientGrpc } from '@nestjs/microservices';
import { Metadata } from '@grpc/grpc-js';
import { firstValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';
import { BaseConfig } from '@archinest/core';
import { createGrpcApp, grpcClientOptions } from '@archinest/grpc';
import { GrpcCurrentUser, GrpcKeycloakAuth } from '@archinest/grpc/keycloak';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';

writeFileSync(
  'whoami.proto',
  'syntax = "proto3"; package demo; service Who { rpc Ask(Empty) returns (Name); } message Empty {} message Name { string name = 1; }',
);

@Controller()
class WhoController {
  @GrpcMethod('Who', 'Ask')
  @GrpcKeycloakAuth({ requiredRoles: ['support'] })
  ask(_request: object, @GrpcCurrentUser('username') name: string): { name: string } {
    return { name };
  }
}

@Module({ imports: [KeycloakModule.forTesting()], controllers: [WhoController] })
class WhoModule {}

interface Who {
  ask(request: object, metadata: Metadata): Observable<{ name: string }>;
}

class WhoConfig extends BaseConfig {}

const config = new WhoConfig();
const url = `127.0.0.1:${20000 + (process.pid % 20000)}`;
const setup = { package: 'demo', protoPath: 'whoami.proto', url };
const app = await createGrpcApp(WhoModule, config, { ...setup, logger: false, errors: { capture: false } });
await app.listen();

const client = ClientProxyFactory.create(grpcClientOptions(config.GRPC, setup)) as unknown as ClientGrpc;
const who = client.getService<Who>('Who');
const keycloak = app.get(KeycloakMock);

for (const realmRoles of [['support'], []]) {
  const token = await keycloak.issueToken({ username: 'ada', realmRoles });
  const metadata = new Metadata();
  metadata.set('authorization', `Bearer ${token}`);
  try {
    console.log(await firstValueFrom(who.ask({}, metadata)));
  } catch (error) {
    const { code, details } = error as { code: number; details: string };
    console.log(code, details);
  }
}
await app.close();
```

Output:

```text
{ name: 'ada' }
7 Insufficient permissions
```

## See also

- [gRPC reference](https://syntaxarc.github.io/ArchiNest/api_reference/grpc/)
- [Protobuf DTOs](https://syntaxarc.github.io/ArchiNest/tutorials/models/protobuf_dtos/)
- [Interceptors](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/interceptors/)
- [Keycloak](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/keycloak/)
- [Error handling](https://syntaxarc.github.io/ArchiNest/tutorials/error_handling/)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
