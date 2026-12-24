# @archinest/saman-ipg

Take card payments through the Saman Shaparak (SEP) internet payment gateway, with the classic adapter or the one for
Neo-PG. They start, verify and reverse a payment over the gateway's JSON API.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/payment_gateways/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/payment_gateways/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

> **Not verified against the real gateway**
>
> This package has only been tested against a stand-in. Try it with your own terminal in a test setup before you take
> payments.

## Installation

```bash
npm install @archinest/saman-ipg @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `SAMAN_SHAPARAK` section of `BaseConfig` reads `SAMAN_SHAPARAK__*` variables.

```bash
SAMAN_SHAPARAK__TERMINAL_ID=1234
```

| Field | Default | Meaning |
| --- | --- | --- |
| `TERMINAL_ID` | empty | Required. Verify and reverse need digits |
| `PAYMENT_URL`, `VERIFY_URL`, `REVERSE_URL` | Services on `sep.shaparak.ir` | Service addresses |
| `ALLOWED_IPG_HOSTS` | `shaparak.ir`, subdomains included | Hosts that Neo-PG may send the customer to |
| `TIMEOUT` | `30` | Seconds |
| `PROXIES` | empty | `https`, `http`, `socks5` and `socks5h`. The first one set in this order is used |

A proxy is an `http`, `https`, `socks5` or `socks5h` URL. When none is configured, `HTTP_PROXY`, `HTTPS_PROXY`,
`ALL_PROXY` and `NO_PROXY` apply.

## Module wiring

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { SamanIpgModule } from '@archinest/saman-ipg';

@Module({ imports: [SamanIpgModule] })
export class AppModule {}
```

The module reads the global configuration and is global. `forRoot` takes `config`, a section that replaces the global
one, and `neoPg`. `forRootAsync` takes `inject` and `useFactory`. A missing terminal id
throws `InvalidArgumentError`.

## Take a payment

A payment has three steps: start it and receive a token, send the customer to the gateway, then verify it when the
customer returns. Inject `SamanShaparakPaymentPort`.

```ts
import { Injectable } from '@nestjs/common';
import { FailedPreconditionError, SamanPaymentRequestDto, SamanVerifyRequestDto } from '@archinest/core';
import { SamanShaparakPaymentPort } from '@archinest/saman-ipg';

@Injectable()
export class CheckoutLogic {
  constructor(private readonly gateway: SamanShaparakPaymentPort) {}

  async start(orderId: string, amount: number): Promise<string> {
    const response = await this.gateway.initiatePayment(
      SamanPaymentRequestDto.validate({ resNum: orderId, amount, redirectUrl: 'https://shop.example.com/callback' }),
    );
    if (response.status !== 1 || response.token === undefined) {
      throw new FailedPreconditionError({ orderId, errorCode: response.errorCode }, { code: 'PAYMENT_REFUSED' });
    }
    return response.token;
  }

  async verify(referenceNumber: string, amount: number): Promise<boolean> {
    const response = await this.gateway.verifyPayment(SamanVerifyRequestDto.validate({ referenceNumber }));
    return response.success && response.originalAmount === amount;
  }
}
```

| Method | Purpose |
| --- | --- |
| `initiatePayment` | Returns `status` `1` with a `token`, or `-1` with `errorCode` and `errorDesc` |
| `verifyPayment` | Takes the reference number from the callback. Returns `success`, `resultCode`, `resultDescription` and the amounts |
| `reversePayment` | Cancels a payment by its reference number |

`tokenExpiryInMin` of the payment request is between 20 and 3600 and defaults to 20.

### Neo-PG

Pass `neoPg: true` to use `SamanNeoPgShaparakPaymentAdapter`. The response then has `ipgUrl`, taken from the `X-IPG-Url`
header, and you redirect the customer there. The URL must use HTTPS and belong to `ALLOWED_IPG_HOSTS`, otherwise
`InvalidArgumentError` is thrown. A successful reply without the header throws `FailedPreconditionError`.

## Verify before you fulfil

The callback comes from the customer's browser. Confirm every payment with the gateway, compare the order and amount
with what you stored, and fulfil an order only once. A [lock](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/redis/#distributed-lock) and a
status column in the database stop two callbacks from fulfilling it twice.

## Error handling

| Failure | Error class |
| --- | --- |
| Network failure or timeout | `UnavailableError` |
| HTTP 5xx, 404, other 4xx | `UnavailableError`, `NotFoundError`, `InvalidArgumentError` |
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
import { SamanPaymentResponseDto, SamanReverseResponseDto, SamanVerifyResponseDto } from '@archinest/core';
import { SamanIpgModule, SamanShaparakPaymentPort } from '@archinest/saman-ipg';

const port: SamanShaparakPaymentPort = {
  initiatePayment: async () => SamanPaymentResponseDto.from({ status: 1, token: 'token-1' }),
  verifyPayment: async () => SamanVerifyResponseDto.from({ success: true, originalAmount: 50_000 }),
  reversePayment: async () => SamanReverseResponseDto.from({ success: true }),
};

const moduleRef = await Test.createTestingModule({
  imports: [SamanIpgModule.forTesting({ port })],
  providers: [CheckoutLogic],
}).compile();
const checkout = moduleRef.get(CheckoutLogic);

console.log(await checkout.start('order-1', 50_000), await checkout.verify('ref-1', 50_000));
await moduleRef.close();
```

Output:

```text
token-1 true
```

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
