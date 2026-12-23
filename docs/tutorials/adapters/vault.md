---
title: Vault
description: Load configuration from HashiCorp Vault at startup, and read secrets, leases and transit keys at run time.
---

# Vault

ArchiNest uses HashiCorp Vault in two ways. `withVaultSecrets` from `@archinest/core` loads settings before the
application starts. `@archinest/vault` provides `VaultPort` for secrets, dynamic credentials and transit encryption
while it runs.

## Installation

```bash
npm install @archinest/vault @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `VAULT` section reads `VAULT__*` variables.

```bash
VAULT__ADDR=https://vault.example.com:8200
VAULT__AUTH_METHOD=approle
VAULT__APPROLE__ROLE_ID=orders
VAULT__APPROLE__SECRET_ID_FILE=/run/secrets/vault-secret-id
```

| Field | Default | Meaning |
| --- | --- | --- |
| `ADDR`, `NAMESPACE` | empty | Server and Enterprise namespace |
| `AUTH_METHOD` | `token` | See below |
| `TOKEN`, `TOKEN_FILE` | empty | For token authentication |
| `MOUNT_POINT` | `secret` | KV version 2 mount |
| `ENABLED`, `SECRET_PATHS` | `false`, empty | Settings loaded at startup |
| `SECRET_CACHE_TTL` | `0` | Seconds the adapter caches a secret. `0` is off |
| `TOKEN_RENEWAL.AUTO_RENEW_TOKEN` | `false` | Renew the token |
| `TOKEN_RENEWAL.RENEW_THRESHOLD_SECONDS` | `60` | Renew when less time is left |
| `HTTP.CONNECT_TIMEOUT`, `HTTP.READ_TIMEOUT` | `5`, `10` | Seconds |
| `TLS.VERIFY_SSL`, `TLS.CA_CERT_PATH` | `true`, empty | Server certificate checks |

The authentication methods are `token`, `approle`, `kubernetes`, `userpass`, `ldap`, `okta`, `jwt`, `aws`, `azure`,
`gcp`, `github` and `cert`. Each has its own block in
[`VaultConfigSection`](../../api_reference/configs.md#core.VaultConfigSection).

## Load settings at startup

With `VAULT__ENABLED=true`, `withVaultSecrets` reads each path in `VAULT__SECRET_PATHS` and merges its keys into the
environment. Name the keys in Vault like the variables, for example `REDIS__PASSWORD`. A value from Vault replaces
the environment variable of the same name. A path that cannot be read stops the startup.

```ts title="src/configs/app.config.ts"
import { BaseConfig, buildConfig, withVaultSecrets } from '@archinest/core';

export class AppConfig extends BaseConfig {}

export const config = buildConfig(AppConfig, await withVaultSecrets(process.env));
```

```bash
VAULT__ENABLED=true
VAULT__SECRET_PATHS=orders/production
```

## Module wiring

The adapter authenticates while the module starts, so a wrong credential fails the startup.

```ts title="src/vault-setup.ts"
import { VaultModule } from '@archinest/vault';
import { config } from './configs/app.config.js';

export const vaultModule = VaultModule.forRoot({ config: config.VAULT });
```

## Secrets

```ts title="src/logics/partner/partner.logic.ts"
import { Injectable } from '@nestjs/common';
import { VaultPort } from '@archinest/vault';

@Injectable()
export class PartnerLogic {
  constructor(private readonly vault: VaultPort) {}

  async apiKey(partner: string): Promise<string> {
    const secret = await this.vault.readSecret(`partners/${partner}`);
    return String(secret['apiKey']);
  }

  rotate(partner: string, apiKey: string): Promise<void> {
    return this.vault.writeSecret(`partners/${partner}`, { apiKey });
  }
}
```

`listSecrets` returns the keys under a path, and `deleteSecret` removes all versions of a secret. The last argument
of these methods overrides `MOUNT_POINT`. With `SECRET_CACHE_TTL`, reads are cached in the process and any write or
delete through the adapter clears the cache.

## Dynamic credentials and transit

```ts
import { VaultPort } from '@archinest/vault';

export async function useLease(vault: VaultPort): Promise<void> {
  const lease = await vault.getDynamicCredentials('database', 'orders-reader');
  await vault.renewLease(lease.leaseId, 3600);
  await vault.revokeLease(lease.leaseId);
}

export async function protect(vault: VaultPort, cardNumber: string): Promise<string> {
  const ciphertext = await vault.encrypt('cards', cardNumber);
  return vault.decrypt('cards', ciphertext);
}
```

`lease.data` holds the credentials and `leaseDuration` their lifetime in seconds. The adapter does not renew leases
by itself. `encrypt` and `decrypt` use the `transit` mount unless you pass another one, and take UTF-8 text.

## Tokens and outages

With `AUTO_RENEW_TOKEN`, the token is checked before each call and renewed when it is close to its end. There is no
timer, so a service that makes no calls for longer than the token lifetime has to log in again. When a call is
rejected with 401 or 403, the adapter logs in once and repeats the call. Token authentication cannot log in again.

## Error handling

| Failure | Error class |
| --- | --- |
| Missing secret or role | `NotFoundError` |
| Policy denies the call | `PermissionDeniedError` |
| Network failure | `NetworkError` |
| Vault sealed, overloaded or rate limited (429, 5xx) | `UnavailableError` |
| Bad request or argument | `InvalidArgumentError` |
| Authentication or configuration failure | `ConfigurationError` |

The classes are in `@archinest/core`.

## Testing

`VaultModule.forTesting({ port })` takes your own `VaultPort`. A test can also override the provider.

```ts title="src/test-module.ts"
import { Test } from '@nestjs/testing';
import { VaultPort } from '@archinest/vault';
import { PartnerLogic } from './logics/partner/partner.logic.js';

export function buildTestModule(fake: Partial<VaultPort>) {
  return Test.createTestingModule({
    providers: [PartnerLogic, { provide: VaultPort, useValue: fake }],
  }).compile();
}
```

## See also

- [Configuration](../config_management.md)
- [Vault API reference](../../api_reference/adapters/vault.md#vault.VaultAdapter)
