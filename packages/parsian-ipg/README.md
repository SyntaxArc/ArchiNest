# @archinest/parsian-ipg

Take card payments through the Parsian Shaparak internet payment gateway. The adapter calls the gateway's SOAP services
to start, confirm and reverse a payment.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/payment_gateways/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/payment_gateways/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

> **Not verified against the real gateway**
>
> This package has only been tested against a stand-in. Try it with your own terminal in a test setup before you take
> payments.

## Installation

```bash
npm install @archinest/parsian-ipg @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `PARSIAN_SHAPARAK` section of `BaseConfig` reads `PARSIAN_SHAPARAK__*` variables.

```bash
PARSIAN_SHAPARAK__LOGIN_ACCOUNT=change-me
```

| Field | Default | Meaning |
| --- | --- | --- |
| `LOGIN_ACCOUNT` | empty | Required. The account the gateway gave you |
| `PAYMENT_WSDL_URL`, `CONFIRM_WSDL_URL`, `REVERSAL_WSDL_URL` | Services on `pec.shaparak.ir` | WSDL addresses |
| `TIMEOUT` | `30` | Seconds |
| `PROXIES` | empty | `https`, `http`, `socks5` and `socks5h`. The first one set in this order is used |

A proxy is an `http`, `https`, `socks5` or `socks5h` URL. When none is configured, `HTTP_PROXY`, `HTTPS_PROXY`,
`ALL_PROXY` and `NO_PROXY` apply.

## Module wiring

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { ParsianIpgModule } from '@archinest/parsian-ipg';

@Module({ imports: [ParsianIpgModule] })
export class AppModule {}
```

The module reads the global configuration and is global. `forRoot` takes `config`, a section that replaces the global
one. `forRootAsync` takes `inject` and `useFactory`. The module downloads the three WSDL
documents while it starts, so the application does not start if the gateway cannot be reached. Operations are posted to
the address each WSDL names. A missing account throws `InvalidArgumentError`.

## Take a payment

A payment has three steps: start it and receive a token, send the customer to the gateway, then confirm it when the
customer returns. Inject `ParsianShaparakPaymentPort`.

```ts
import { Injectable } from '@nestjs/common';
import { FailedPreconditionError, ParsianConfirmWithAmountRequestDto, ParsianPaymentRequestDto } from '@archinest/core';
import { ParsianShaparakPaymentPort } from '@archinest/parsian-ipg';

@Injectable()
export class CheckoutLogic {
  constructor(private readonly gateway: ParsianShaparakPaymentPort) {}

  async start(orderId: number, amount: number): Promise<number> {
    const response = await this.gateway.initiatePayment(
      ParsianPaymentRequestDto.validate({ orderId, amount, callbackUrl: 'https://shop.example.com/callback' }),
    );
    if (response.status !== 0 || response.token === undefined) {
      throw new FailedPreconditionError({ orderId, status: response.status }, { code: 'PAYMENT_REFUSED' });
    }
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

A `status` of `0` means success. The adapter returns other statuses in the response and does not throw for them, so check
each one. Store the token with the order and redirect the customer to the gateway's payment page with it, as your
merchant documentation describes.

| Method | Purpose |
| --- | --- |
| `initiatePayment` | Starts a payment and returns `token`, `status` and `message` |
| `confirmPayment` | Confirms by token only |
| `confirmPaymentWithAmount` | Confirms, and lets the gateway check the order id and amount |
| `reversePayment` | Cancels a payment |

## Verify before you fulfil

The callback comes from the customer's browser. Confirm every payment with the gateway, compare the order and amount
with what you stored, and fulfil an order only once. A [lock](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/redis/#distributed-lock) and a
status column in the database stop two callbacks from fulfilling it twice.

## Error handling

| Failure | Error class |
| --- | --- |
| Network failure or timeout | `UnavailableError` |
| SOAP fault, or HTTP status other than 200 | `UnavailableError` |
| Unreadable reply | `InternalError` |
| Invalid request | `InvalidArgumentError` |

The classes are in `@archinest/core`.

> **Unknown outcome**
>
> After a timeout, the gateway may have processed the request. Check the state of the transaction before you retry or
> fulfil the order. The adapter does not retry.

## Testing

`forTesting` registers your own port, so no gateway is contacted.

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ParsianConfirmResponseDto, ParsianPaymentResponseDto, ParsianReverseResponseDto } from '@archinest/core';
import { ParsianIpgModule, ParsianShaparakPaymentPort } from '@archinest/parsian-ipg';

const port: ParsianShaparakPaymentPort = {
  initiatePayment: async () => ParsianPaymentResponseDto.from({ status: 0, token: 1001 }),
  confirmPayment: async () => ParsianConfirmResponseDto.from({ status: 0 }),
  confirmPaymentWithAmount: async () => ParsianConfirmResponseDto.from({ status: 0 }),
  reversePayment: async () => ParsianReverseResponseDto.from({ status: 0 }),
};

const moduleRef = await Test.createTestingModule({
  imports: [ParsianIpgModule.forTesting({ port })],
  providers: [CheckoutLogic],
}).compile();
const checkout = moduleRef.get(CheckoutLogic);

console.log(await checkout.start(1, 50_000), await checkout.confirm(1001, 1, 50_000));
await moduleRef.close();
```

Output:

```text
1001 true
```

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
