---
title: Error Handling
description: Throw domain errors with stable codes, turn them into HTTP and gRPC responses, localise messages and keep internal details private.
---

# Error Handling

Logic throws a domain error. It does not know about HTTP or gRPC: each error class carries its HTTP status, its gRPC
status and a stable code, and the transport layer builds the response from them.

## Installation

```bash
npm install @archinest/core @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
```

## Basic error handling

All errors extend [`BaseError`](../api_reference/models/errors.md#core.BaseError). The constructor takes `details`
(data for the caller) and options: `message`, `code` and `cause`.

```ts
import { NotFoundError } from '@archinest/core';

const error = new NotFoundError({ resourceType: 'user', id: '42' });

console.log(error.name, error.code, error.httpStatus, error.grpcStatus);
console.log(error.message, error.details);
```

```text title="Output"
NotFoundError NOT_FOUND 404 5
Requested resource not found: user { resourceType: 'user', id: '42' }
```

The ready-made errors are grouped by meaning:

| Group | Examples | HTTP |
| --- | --- | --- |
| Authentication | `UnauthenticatedError`, `TokenExpiredError`, `InvalidCredentialsError` | 401 |
| Permission | `PermissionDeniedError`, `AccountLockedError` | 403 |
| Validation | `InvalidArgumentError`, `OutOfRangeError`, `InvalidNationalCodeError` | 400 |
| Resources | `NotFoundError`, `AlreadyExistsError`, `ConflictError`, `ResourceExhaustedError` | 404, 409, 429 |
| Business rules | `BusinessRuleViolationError`, `InvalidStateError`, `InsufficientBalanceError` | 402, 409 |
| Network | `RateLimitExceededError`, `ServiceUnavailableError`, `GatewayTimeoutError` | 429, 503, 504 |
| Database and cache | `DatabaseQueryError`, `DatabaseDeadlockError`, `CacheUnavailableError` | 409, 500, 503 |
| System | `InternalError`, `ConfigurationError`, `DeadlineExceededError` | 408, 500, 503 |

The full list is in the [error reference](../api_reference/models/errors.md).

## Business logic errors

Define the errors of your domain by extending the category that fits. Give each one its own code and its message in
English and in Persian. The HTTP status and the gRPC status come from the parent class.

```ts title="src/models/errors/order.errors.ts"
import { BusinessRuleViolationError, NotFoundError } from '@archinest/core';

export class OrderNotFoundError extends NotFoundError {
  static override readonly code = 'ORDER_NOT_FOUND';
  static override readonly messageEn = 'Order not found';
  static override readonly messageFa = 'سفارش پیدا نشد';
}

export class OrderAlreadyShippedError extends BusinessRuleViolationError {
  static override readonly code = 'ORDER_ALREADY_SHIPPED';
  static override readonly messageEn = 'A shipped order cannot be cancelled';
  static override readonly messageFa = 'سفارش ارسال‌شده لغو نمی‌شود';
}
```

The logic states the rule and throws. It does not catch errors only to rename or log them.

```ts title="src/logics/order/order.logic.ts"
import { Injectable } from '@nestjs/common';
import { OrderAlreadyShippedError, OrderNotFoundError } from '../../models/errors/order.errors.js';

@Injectable()
export class OrderLogic {
  private readonly shipped = new Set(['100']);
  private readonly orders = new Set(['100', '101']);

  cancel(orderId: string): void {
    if (!this.orders.has(orderId)) throw new OrderNotFoundError({ orderId });
    if (this.shipped.has(orderId)) throw new OrderAlreadyShippedError({ orderId });
    this.orders.delete(orderId);
  }
}
```

## HTTP responses

[`AppUtils.createHttpApp`](../api_reference/helpers/utils.md#core.AppUtils) registers
[`ApplicationExceptionFilter`](../api_reference/helpers/errors.md#core.ApplicationExceptionFilter), so a controller
needs no `try` block. The body has `statusCode`, `code`, `message` and, for errors below 500, `details`.

```ts
import 'reflect-metadata';
import { Controller, Delete, HttpCode, Module, Param } from '@nestjs/common';
import { AppUtils, BaseConfig, LanguageType } from '@archinest/core';

@Controller('orders')
class OrderController {
  constructor(private readonly orders: OrderLogic) {}

  @Delete(':id')
  @HttpCode(204)
  cancel(@Param('id') id: string): void {
    this.orders.cancel(id);
  }
}

@Module({ controllers: [OrderController], providers: [OrderLogic] })
class OrderModule {}

class AppConfig extends BaseConfig {
  override LANGUAGE = LanguageType.En;
}

const config = AppConfig.load();

const app = await AppUtils.createHttpApp(OrderModule, config, { nest: { logger: false } });
await app.listen(0, '127.0.0.1');

for (const id of ['100', '999']) {
  const response = await fetch(`${await app.getUrl()}/orders/${id}`, { method: 'DELETE' });
  console.log(response.status, await response.text());
}
await app.close();
```

```text title="Output"
409 {"statusCode":409,"code":"ORDER_ALREADY_SHIPPED","message":"A shipped order cannot be cancelled","details":{"orderId":"100"}}
404 {"statusCode":404,"code":"ORDER_NOT_FOUND","message":"Order not found","details":{"orderId":"999"}}
```

The filter also handles everything else:

| Thrown | Response |
| --- | --- |
| A `BaseError` below 500 | Its status, code, localised message and details |
| A `BaseError` of 500 or more | Its status and code, the message `Internal server error`, no details |
| A Nest `HttpException` | The Nest response, unchanged |
| Anything else | 500 `UNKNOWN_ERROR`, with the same hidden message |

A request body that fails validation is answered with 422 `VALIDATION_ERROR` and `details.validationErrors`.
Server-sent event streams that fail after the response has started end with an `error` event that holds the same body.

To install the filter in an application you create yourself:

```ts
import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ApplicationExceptionFilter, LanguageType, SseErrorInterceptor } from '@archinest/core';

export function useErrorHandling(application: INestApplication): void {
  const options = { language: LanguageType.En };
  application.useGlobalFilters(new ApplicationExceptionFilter(application.get(HttpAdapterHost), options));
  application.useGlobalInterceptors(new SseErrorInterceptor(options));
}
```

`language` may also be a function of the request, for example to read `Accept-Language`. If you only want domain
errors handled and everything else left to Nest, use `DomainExceptionFilter` instead.

For gRPC the same errors become a status code, a message and an `additional_data` trailer. See
[gRPC](grpc.md).

## Messages and languages

Messages are Persian by default, because `LANGUAGE` is `FA`. Every error class holds both texts, `messageEn` and
`messageFa`, and a class that leaves one out uses the text of its parent. A text may name what `details` holds,
such as `{resourceType}` in the message of `NotFoundError`.

```ts
import { LanguageType, toErrorBody } from '@archinest/core';

const missing = new OrderNotFoundError({ orderId: '42' });

console.log(toErrorBody(missing, LanguageType.En).message);
console.log(toErrorBody(missing, LanguageType.Fa).message);
```

```text title="Output"
Order not found
سفارش پیدا نشد
```

!!! note
    A `message` passed to the constructor is shown in English only. In Persian the `messageFa` of the class is used.

## System errors

Errors of the adapters already use these classes: a lost database connection is a `DatabaseConnectionError`, an
unreachable Keycloak is a `KeycloakUnavailableError`. Let them pass. Wrap a foreign error only when your own code
calls a library, and keep the original as `cause` so that logs and traces show it.

```ts
import { readFile } from 'node:fs/promises';
import { StorageError } from '@archinest/core';

export async function readTemplate(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new StorageError({ path }, { cause: error });
  }
}
```

[`resolveError`](../api_reference/helpers/errors.md#core.resolveError) turns any thrown value into a `BaseError`,
which is useful in a consumer or a job that has no exception filter. An unknown value becomes an `InternalError`.

## Logging and monitoring

The HTTP filter and the gRPC filter report each error through
[`captureException`](../api_reference/helpers/errors.md#core.captureException). It logs the error with its stack and,
when OpenTelemetry is installed, records it on the active span. Errors below 500 do not mark the span as failed. Call
it yourself only where no filter sees the error:

```ts
import { captureException, resolveError } from '@archinest/core';

export async function runJob(job: () => Promise<void>): Promise<boolean> {
  try {
    await job();
    return true;
  } catch (error) {
    captureException(error);
    return !resolveError(error).retryable;
  }
}
```

Never put passwords, tokens or card numbers into `details`: they are returned to the caller for errors below 500.

## Recovery

`retryable` marks failures that may succeed when the whole operation runs again, such as a database deadlock or a
serialization failure. Combine [`@Retry`](helpers/decorators.md) with the error classes, and put it outside the
transaction so that every attempt starts a new one.

```ts
import { Injectable } from '@nestjs/common';
import { Transactional, DatabaseDeadlockError, DatabaseSerializationError, Retry } from '@archinest/core';

@Injectable()
export class TransferLogic {
  @Retry({ maxRetries: 3, delay: 0.1, backoff: 2, retryOn: [DatabaseDeadlockError, DatabaseSerializationError] })
  @Transactional()
  async transfer(from: string, to: string): Promise<void> {
    await Promise.resolve([from, to]);
  }
}
```

When every attempt fails, `@Retry` throws `ResourceExhaustedError` with the last error as `cause`.

## OpenAPI

[`getNestExceptionResponses`](../api_reference/helpers/errors.md#core.getNestExceptionResponses) describes the
responses of a set of errors, keyed by status, for use with `@ApiResponse` of `@nestjs/swagger`. It always includes
422.

```ts
import { AlreadyExistsError, NotFoundError, getNestExceptionResponses } from '@archinest/core';

console.log(Object.keys(getNestExceptionResponses([NotFoundError, AlreadyExistsError])));
```

```text title="Output"
[ '404', '409', '422' ]
```

## Testing

Assert on the class and the code, not on the message, which depends on the language.

## See also

- [Error reference](../api_reference/models/errors.md)
- [Error helpers](../api_reference/helpers/errors.md)
- [Decorators](helpers/decorators.md)
- [gRPC](grpc.md)
