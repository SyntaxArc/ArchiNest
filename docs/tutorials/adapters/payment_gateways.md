---
title: Payment Gateways
description: Take card payments through the Parsian and Saman Shaparak internet payment gateways.
---

# Payment Gateways

Two packages connect to Iranian Shaparak gateways. `@archinest/parsian-ipg` talks SOAP to Parsian, and
`@archinest/saman-ipg` talks JSON to Saman (SEP), with a second adapter for Neo-PG. A payment has three steps: start
it and receive a token, send the customer to the gateway, then confirm or verify it when the customer returns.

!!! warning "Not verified against the real gateways"
    These packages have only been tested against stand-ins. Try them with your own terminal in a test setup before you
    take payments.

## Installation

=== "Parsian"

    ```bash
    npm install @archinest/parsian-ipg @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
    ```

=== "Saman"

    ```bash
    npm install @archinest/saman-ipg @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
    ```

## Configuration

```bash
PARSIAN_SHAPARAK__LOGIN_ACCOUNT=change-me
SAMAN_SHAPARAK__TERMINAL_ID=1234
```

| Section | Field | Default |
| --- | --- | --- |
| `PARSIAN_SHAPARAK` | `LOGIN_ACCOUNT` | empty, required |
| | `PAYMENT_WSDL_URL`, `CONFIRM_WSDL_URL`, `REVERSAL_WSDL_URL` | Services on `pec.shaparak.ir` |
| `SAMAN_SHAPARAK` | `TERMINAL_ID` | empty, required. Verify and reverse need digits |
| | `PAYMENT_URL`, `VERIFY_URL`, `REVERSE_URL` | Services on `sep.shaparak.ir` |
| | `ALLOWED_IPG_HOSTS` | `shaparak.ir`, subdomains included |
| Both | `TIMEOUT` | `30` seconds |
| Both | `PROXIES` | `https`, `http`, `socks5` and `socks5h`, empty. The first one set in this order is used |

A proxy is an `http`, `https`, `socks5` or `socks5h` URL, with a user and password if it needs them. With `socks5h`
the proxy resolves the gateway's name. When no proxy is configured, `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and
`NO_PROXY` apply.

## Module wiring

Both modules read the global configuration:

```ts
import { Module } from '@nestjs/common';
import { ParsianIpgModule } from '@archinest/parsian-ipg';
import { SamanIpgModule } from '@archinest/saman-ipg';

@Module({ imports: [ParsianIpgModule, SamanIpgModule] })
export class PaymentModule {}
```

`forRoot` takes `config`, a section that replaces the global one, and `SamanIpgModule.forRoot({ neoPg: true })` selects
Neo-PG. `forRootAsync` takes a factory.

The Parsian module downloads the three WSDL documents while it starts, so the application does not start if the
gateway cannot be reached. Operations are posted to the address each WSDL names. A missing account or terminal id
throws `InvalidArgumentError`.

## Parsian

Inject `ParsianShaparakPaymentPort`. A `status` of `0` means success. The adapter returns other statuses in the
response and does not throw for them, so check each one. The logic turns a refused start into a domain error.

```ts title="src/models/errors/payment.errors.ts"
import { FailedPreconditionError } from '@archinest/core';

export class PaymentRefusedError extends FailedPreconditionError {
  constructor(orderId: string | number) {
    super({ orderId }, { code: 'PAYMENT_REFUSED' });
  }
}
```

```ts title="src/logics/checkout/parsian-checkout.logic.ts"
import { Injectable } from '@nestjs/common';
import { ParsianConfirmWithAmountRequestDto, ParsianPaymentRequestDto } from '@archinest/core';
import { PaymentRefusedError } from '../../models/errors/payment.errors.js';
import { ParsianShaparakPaymentPort } from '@archinest/parsian-ipg';

@Injectable()
export class ParsianCheckoutLogic {
  constructor(private readonly gateway: ParsianShaparakPaymentPort) {}

  async start(orderId: number, amount: number): Promise<number> {
    const response = await this.gateway.initiatePayment(
      ParsianPaymentRequestDto.validate({ orderId, amount, callbackUrl: 'https://shop.example.com/callback' }),
    );
    if (response.status !== 0 || response.token === undefined) throw new PaymentRefusedError(orderId);
    return response.token;
  }

  async confirm(token: number, orderId: number, amount: number): Promise<boolean> {
    const response = await this.gateway.confirmPaymentWithAmount(
      ParsianConfirmWithAmountRequestDto.validate({ token, orderId, amount }),
    );
    return response.status === 0;
  }
}
```

Store the token with the order and redirect the customer to the gateway's payment page with it, as your merchant
documentation describes. `confirmPayment` confirms by token only. `confirmPaymentWithAmount` also lets the gateway
check the order id and amount. `reversePayment` cancels a payment.

## Saman

Inject `SamanShaparakPaymentPort`. `initiatePayment` returns `status` `1` with a `token`, or `-1` with `errorCode`
and `errorDesc`. `verifyPayment` and `reversePayment` take the reference number from the callback and return
`success`, `resultCode` and `resultDescription`.

```ts title="src/logics/checkout/saman-checkout.logic.ts"
import { Injectable } from '@nestjs/common';
import { SamanPaymentRequestDto, SamanVerifyRequestDto } from '@archinest/core';
import { SamanShaparakPaymentPort } from '@archinest/saman-ipg';
import { PaymentRefusedError } from '../../models/errors/payment.errors.js';

@Injectable()
export class SamanCheckoutLogic {
  constructor(private readonly gateway: SamanShaparakPaymentPort) {}

  async start(orderId: string, amount: number): Promise<string> {
    const response = await this.gateway.initiatePayment(
      SamanPaymentRequestDto.validate({ resNum: orderId, amount, redirectUrl: 'https://shop.example.com/callback' }),
    );
    if (response.status !== 1 || response.token === undefined) throw new PaymentRefusedError(orderId);
    return response.token;
  }

  async verify(referenceNumber: string, amount: number): Promise<boolean> {
    const response = await this.gateway.verifyPayment(SamanVerifyRequestDto.validate({ referenceNumber }));
    return response.success && response.originalAmount === amount;
  }
}
```

`tokenExpiryInMin` is between 20 and 3600 and defaults to 20.

### Neo-PG

Pass `neoPg: true` to use `SamanNeoPgShaparakPaymentAdapter`. The response then has `ipgUrl`, taken from the
`X-IPG-Url` header, and you redirect the customer there. The URL must use HTTPS and belong to `ALLOWED_IPG_HOSTS`,
otherwise `InvalidArgumentError` is thrown. A successful reply without the header throws `FailedPreconditionError`.

## Verify before you fulfil

!!! warning
    The callback comes from the customer's browser. Confirm every payment with the gateway, compare the order and
    amount with what you stored, and fulfil an order only once. A [lock](redis.md#distributed-lock) and a status
    column in the database stop two callbacks from fulfilling it twice.

## Error handling

| Failure | Parsian | Saman |
| --- | --- | --- |
| Network failure or timeout | `UnavailableError` | `UnavailableError` |
| SOAP fault, or HTTP status other than 200 | `UnavailableError` | not applicable |
| HTTP 5xx, 404, other 4xx | not applicable | `UnavailableError`, `NotFoundError`, `InvalidArgumentError` |
| Unreadable reply | `InternalError` | `InternalError` |
| Invalid request | `InvalidArgumentError` | `InvalidArgumentError` |

!!! warning "Unknown outcome"
    After a timeout on confirm, verify or reverse, the gateway may have processed the request. Check the state of the
    transaction before you retry or fulfil the order. The adapters do not retry.

## Testing

`forTesting` registers your own port.

```ts title="src/checkout-demo.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { SamanIpgModule, SamanShaparakPaymentPort } from '@archinest/saman-ipg';
import { SamanCheckoutLogic } from './logics/checkout/saman-checkout.logic.js';

const port: SamanShaparakPaymentPort = {
  initiatePayment: async () => ({ status: 1, token: 'token-1' }) as never,
  verifyPayment: async () => ({ success: true, originalAmount: 50_000 }) as never,
  reversePayment: async () => ({ success: true }) as never,
};

const moduleRef = await Test.createTestingModule({
  imports: [SamanIpgModule.forTesting({ port })],
  providers: [SamanCheckoutLogic],
}).compile();
const checkout = moduleRef.get(SamanCheckoutLogic);

console.log(await checkout.start('order-1', 50_000));
console.log(await checkout.verify('ref-1', 50_000));
await moduleRef.close();
```

```text title="Output"
token-1
true
```

## See also

- [Error handling](../error_handling.md)
- [Payment gateways API reference](../../api_reference/adapters/payment_gateways.md)
