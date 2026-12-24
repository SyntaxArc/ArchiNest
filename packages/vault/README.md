<!-- Generated from docs/tutorials/adapters/vault.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/vault

ArchiNest uses HashiCorp Vault in two ways. The configuration of `@archinest/core` can take its settings from Vault when
the application starts. `@archinest/vault` provides `VaultPort` for secrets, dynamic credentials and transit encryption
while it runs.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/vault/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/vault/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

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
| `USERNAME`, `PASSWORD`, `PASSWORD_FILE` | empty | For `userpass`, `ldap` and `okta` |
| `TOKEN_RENEWAL__AUTO_RENEW_TOKEN` | `false` | Renew the token |
| `TOKEN_RENEWAL__RENEW_THRESHOLD_SECONDS` | `60` | Renew when less time is left |
| `HTTP__CONNECT_TIMEOUT`, `HTTP__READ_TIMEOUT` | `5`, `10` | Seconds |
| `HTTP__RETRIES_MAX_ATTEMPTS` | `3` | Attempts for one request |
| `TLS__VERIFY_SSL`, `TLS__CA_CERT_PATH` | `true`, empty | Server certificate checks |
| `TLS__CLIENT_CERT_PATH`, `TLS__CLIENT_KEY_PATH` | empty | Mutual TLS, and the `cert` method |

The authentication methods are `token`, `approle`, `kubernetes`, `userpass`, `ldap`, `okta`, `jwt`, `aws`, `azure`,
`gcp`, `github` and `cert`. Each has its own block, such as `KUBERNETES__ROLE` or `JWT_AUTH__JWT_FILE`, in
[`VaultConfigSection`](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.VaultConfigSection).

Requests follow the redirects of a standby node, and go through the proxy of `HTTPS_PROXY`, `HTTP_PROXY` and
`NO_PROXY`.

## Load settings at startup

This needs no code and no package other than `@archinest/core`:

```bash
VAULT__ENABLED=true
VAULT__SECRET_PATHS=orders/production
```

`ConfigModule.forRoot(AppConfig)` then reads each path in `VAULT__SECRET_PATHS`. Name the keys in Vault like the
variables, for example `REDIS__PASSWORD`, or nest them: `{"REDIS": {"PASSWORD": "..."}}`. A value from Vault replaces the
environment variable of the same name. A path that cannot be read stops the startup. Outside Nest, use
`await AppConfig.loadAsync()`, because reading Vault is asynchronous.

## Module wiring

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { VaultModule } from '@archinest/vault';

export class AppConfig extends BaseConfig {}

@Module({ imports: [ConfigModule.forRoot(AppConfig), VaultModule] })
export class AppModule {}
```

The module reads `VAULT` from the global configuration and is global. Inject `VaultPort` or `VaultAdapter`. The adapter
authenticates while the module starts, so a wrong credential fails the startup. For a second server, pass another
section: `VaultModule.forRoot({ config })`.

## Secrets

`src/logics/partner/partner.logic.ts`

```ts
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

With `TOKEN_RENEWAL__AUTO_RENEW_TOKEN`, the token is checked before each call and renewed when it is close to its end. There is no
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

`src/test-module.ts`

```ts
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

- [Configuration](https://syntaxarc.github.io/ArchiNest/tutorials/config_management/)
- [Vault API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/vault/#vault.VaultAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
