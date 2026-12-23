# @archinest/parsian-ipg

Parsian Shaparak payment gateway for [ArchiNest](https://github.com/SyntaxArc/ArchiNest): payment, confirmation and reversal over SOAP.

> **Not verified against the real gateway.** This package has only been tested against a stand-in. Try it with your own terminal in a test setup before taking payments.

## Install

```
npm install @archinest/core @archinest/parsian-ipg @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { ParsianShaparakConfigSection } from '@archinest/core';
import { ParsianIpgModule, ParsianShaparakPaymentPort } from '@archinest/parsian-ipg';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Payments {
  constructor(readonly gateway: ParsianShaparakPaymentPort) {}
}

@Module({ imports: [ParsianIpgModule.forRoot({ config: new ParsianShaparakConfigSection() })], providers: [Payments] })
export class AppModule {}
```

The port has `initiatePayment`, `confirmPayment`, `confirmPaymentWithAmount` and `reversePayment`. Settings are in `ParsianShaparakConfigSection` of `@archinest/core`, with environment names `PARSIAN_SHAPARAK__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
