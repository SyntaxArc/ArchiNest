# @archinest/vault

HashiCorp Vault for [ArchiNest](https://github.com/SyntaxArc/ArchiNest): KV v2 secrets, dynamic credentials, leases and the transit engine.

## Install

```
npm install @archinest/core @archinest/vault @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { VaultConfigSection } from '@archinest/core';
import { VaultModule, VaultPort } from '@archinest/vault';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Keys {
  constructor(private readonly vault: VaultPort) {}

  payment(): Promise<Record<string, unknown>> {
    return this.vault.readSecret('payment');
  }
}

@Module({ imports: [VaultModule.forRoot({ config: new VaultConfigSection() })], providers: [Keys] })
export class AppModule {}
```

Settings are in `VaultConfigSection` of `@archinest/core`, with environment names `VAULT__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
