# @archinest/saman-ipg

Saman Shaparak (SEP) payment gateway for [ArchiNest](https://github.com/SyntaxArc/ArchiNest), with the classic and Neo-PG adapters.

> **Not verified against the real gateway.** This package has only been tested against a stand-in. Try it with your own terminal in a test setup before taking payments.

## Install

```
npm install @archinest/core @archinest/saman-ipg @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { SamanShaparakConfigSection } from '@archinest/core';
import { SamanIpgModule, SamanShaparakPaymentPort } from '@archinest/saman-ipg';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Payments {
  constructor(readonly gateway: SamanShaparakPaymentPort) {}
}

@Module({ imports: [SamanIpgModule.forRoot({ config: new SamanShaparakConfigSection() })], providers: [Payments] })
export class AppModule {}
```

The port has `initiatePayment`, `verifyPayment` and `reversePayment`. Pass `neoPg: true` for Neo-PG. Settings are in `SamanShaparakConfigSection` of `@archinest/core`, with environment names `SAMAN_SHAPARAK__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
