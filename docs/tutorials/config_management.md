---
title: Configuration Management
description: Define typed configuration sections, override them from the environment, validate them at startup and load secrets from Vault.
---

# Configuration Management

A configuration is one class that extends `BaseConfig`. It has a section for the application and one for each
integration. [`buildConfig`](../api_reference/configs.md#core.buildConfig) creates it, applies the environment,
validates it and returns a plain object that you pass to your modules.

## Installation

```bash
npm install @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Basic configuration

Set the defaults of your service in the constructor. Add a section of your own for settings that no built-in section
has. A section is a class with fields, and it may have a `validate()` method that returns a list of problems.

```ts title="src/configs/app.config.ts"
import { BaseConfig, LanguageType, buildConfig } from '@archinest/core';

export class CatalogConfigSection {
  PAGE_SIZE = 20;
  FEATURED_TAGS: string[] = [];

  validate(): string[] {
    return this.PAGE_SIZE >= 1 && this.PAGE_SIZE <= 100 ? [] : ['CATALOG__PAGE_SIZE must be between 1 and 100'];
  }
}

export class AppConfig extends BaseConfig {
  CATALOG = new CatalogConfigSection();

  constructor() {
    super();
    this.APP.NAME = 'catalog';
    this.APP.LANGUAGE = LanguageType.En;
    this.HTTP.SERVE_PORT = 8080;
  }
}
```

In an application you call `buildConfig(AppConfig)` once, at startup. It reads `process.env`. The second argument
replaces the environment, which is useful in tests and on this page:

```ts
import { buildConfig } from '@archinest/core';

const config = buildConfig(AppConfig, {
  HTTP__SERVE_PORT: '9000',
  CATALOG__PAGE_SIZE: '50',
  CATALOG__FEATURED_TAGS: 'new,sale',
  POSTGRES__HOST: 'db.example.com',
});

console.log(config.APP.NAME, config.HTTP.SERVE_PORT);
console.log(config.CATALOG.PAGE_SIZE, config.CATALOG.FEATURED_TAGS);
console.log(config.POSTGRES.HOST, config.POSTGRES.PORT);
```

```text title="Output"
catalog 9000
50 [ 'new', 'sale' ]
db.example.com 5432
```

## Sections

| Field of `BaseConfig` | Used by |
| --- | --- |
| `APP`, `HTTP`, `LOGGING`, `OTEL` | The application, the HTTP server, logging and telemetry |
| `POSTGRES`, `MYSQL`, `SQLITE`, `STARROCKS`, `PAGINATION` | SQL adapters and search |
| `REDIS`, `KAFKA`, `MINIO`, `ELASTIC`, `SCYLLADB`, `EMAIL`, `TEMPORAL` | The adapter of the same name |
| `KEYCLOAK`, `AUTH` | Keycloak, and the JWT, password and TOTP helpers |
| `GRPC`, `GRPC_RATE_LIMIT` | gRPC servers and clients |
| `VAULT` | The Vault adapter and Vault-backed secrets |
| `DATETIME`, `FILE` | The holiday lookup and secure file links |
| `PARSIAN_SHAPARAK`, `SAMAN_SHAPARAK` | Payment gateways |

The fields and defaults of every section are listed in the
[configuration reference](../api_reference/configs.md).

## Environment variables

A variable is named `SECTION__FIELD`, with two underscores. Nested sections add one more part, for example
`HTTP__CORS__ALLOW_CREDENTIALS` or `GRPC__TLS__CERT_FILE`. Names are case sensitive.

The type of the default decides how the text is read:

| Default | Accepted text |
| --- | --- |
| string | Used as it is, including an empty string |
| number | Anything `Number()` accepts |
| boolean | `true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off` |
| list | `a,b,c` or a JSON array such as `["a","b"]` |
| object, such as `GRPC.SERVER_OPTIONS` | A JSON object |

A variable whose first part is not a section is ignored, so unrelated variables of the machine do no harm. Inside a
known section, a name that matches no field is an error. A field that sits directly on your class, outside a section,
cannot be set from the environment.

## Defaults and customize()

`buildConfig` works in this order:

1. The constructor sets the defaults.
2. Environment variables replace them.
3. Every section is validated.
4. `customize()` runs.

Use the constructor for defaults that a deployment may change. Use `customize()` for values that are derived from
other values, or that no deployment may change. Whatever `customize()` assigns wins over the environment, and it is
not validated again.

```ts
import { BaseConfig, buildConfig } from '@archinest/core';

class OrdersConfig extends BaseConfig {
  constructor() {
    super();
    this.APP.NAME = 'orders';
    this.REDIS.DATABASE = 2;
  }

  override customize(): void {
    this.HTTP.PROJECT_NAME = this.APP.NAME;
    this.PAGINATION.MAX_ITEMS = 500;
  }
}

const orders = buildConfig(OrdersConfig, {
  APP__NAME: 'orders-eu',
  REDIS__DATABASE: '5',
  PAGINATION__MAX_ITEMS: '100',
});

console.log(orders.HTTP.PROJECT_NAME, orders.REDIS.DATABASE, orders.PAGINATION.MAX_ITEMS);
```

```text title="Output"
orders-eu 5 500
```

`PAGINATION.MAX_ITEMS` limits the page size of every search, and it is also the default count threshold of the SQL
sections. See [Search Totals](adapters/search_totals.md).

## Environment names

`APP.ENVIRONMENT` is one of `local` (the default), `test`, `alpha`, `beta`, `development`, `staging` and
`production`. The helper functions group them:

| Helper | True for | `environmentLogLevel` |
| --- | --- | --- |
| `isLocalEnvironment` | `local` | `debug` |
| `isDevEnvironment` | `development` | `debug` |
| `isTestEnvironment` | `test`, `alpha`, `beta` | `info` |
| `isProductionEnvironment` | `staging`, `production` | `warn` |

```ts
import { EnvironmentType, environmentLogLevel, isProductionEnvironment } from '@archinest/core';

for (const environment of [EnvironmentType.Local, EnvironmentType.Beta, EnvironmentType.Staging]) {
  console.log(environment, isProductionEnvironment(environment), environmentLogLevel(environment));
}
```

```text title="Output"
local false debug
beta false info
staging true warn
```

## Validation

A bad value stops the startup with a [`ConfigError`](../api_reference/configs.md#core.ConfigError). It lists every
problem at once in `issues`, so one run shows all of them.

```ts
import { ConfigError, buildConfig } from '@archinest/core';

try {
  buildConfig(AppConfig, {
    APP__ENVIRONMENT: 'prod',
    HTTP__SERVE_PORT: 'http',
    CATALOG__PAGE_SIZE: '500',
    REDIS__HOSTNAME: 'cache.example.com',
  });
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.log(error.message);
}
```

```text title="Output"
Invalid configuration:
- HTTP__SERVE_PORT must be a number
- REDIS__HOSTNAME does not match any config field
- APP__ENVIRONMENT must be one of local, test, alpha, beta, development, staging, production
- CATALOG__PAGE_SIZE must be between 1 and 100
```

## .env files

ArchiNest does not read `.env` files by itself. Node does:

```bash title=".env"
APP__ENVIRONMENT=development
HTTP__SERVE_PORT=8081
POSTGRES__PASSWORD=change-me
```

```bash
node --env-file=.env dist/main.js
```

Keep `.env` out of version control. A variable that is already set in the process wins over the file.

## Configuration template

[`configTemplate`](../api_reference/configs.md#core.configTemplate) writes every variable of your class with its
default. Use it to create an `.env.example` file. Some secret fields are printed without a value, and you should
still review the file before you commit it.

```ts
import { configTemplate } from '@archinest/core';

const lines = configTemplate(AppConfig).split('\n');
console.log(lines.filter((line) => line.startsWith('CATALOG__') || line.startsWith('APP__')).join('\n'));
```

```text title="Output"
APP__NAME=catalog
APP__VERSION=0.0.0
APP__ENVIRONMENT=local
APP__LANGUAGE=EN
CATALOG__PAGE_SIZE=20
CATALOG__FEATURED_TAGS=
```

## Passing configuration to modules

Every integration module takes its own section, so an adapter sees only what it needs.

```ts
import { Module } from '@nestjs/common';
import { buildConfig } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';

const settings = buildConfig(AppConfig);

@Module({ imports: [SQLiteModule.forRoot({ config: settings.SQLITE, entities: [] })] })
export class AppModule {}
```

To inject the whole configuration, register it as a provider and use `forRootAsync`:

```ts
import { Global, Module } from '@nestjs/common';
import { buildConfig } from '@archinest/core';

@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: () => buildConfig(AppConfig) }],
  exports: [AppConfig],
})
export class ConfigModule {}
```

## Secrets

Read secrets from the environment of the process or from Vault. Do not write them as defaults in the class.

Some sections hide their secret fields, for example `VAULT.TOKEN`, `EMAIL.PASSWORD` and `MINIO.SECRET_KEY`: they are
left out of `JSON.stringify`. Others are ordinary strings, such as `REDIS.PASSWORD`, `POSTGRES.PASSWORD` and
`KEYCLOAK.CLIENT_SECRET`. Never log a whole configuration object or a whole section.

## Vault-backed secrets

[`withVaultSecrets`](../api_reference/configs.md#core.withVaultSecrets) reads KV version 2 secrets and merges them
into an environment. Call it before `buildConfig`. It does nothing unless `VAULT__ENABLED` is true.

```ts
import { buildConfig, withVaultSecrets } from '@archinest/core';

export const loaded = buildConfig(AppConfig, await withVaultSecrets(process.env));
```

Configure the connection with environment variables:

```bash
export VAULT__ENABLED=true
export VAULT__ADDR=https://vault.example.com:8200
export VAULT__AUTH_METHOD=token
export VAULT__TOKEN_FILE=/run/secrets/vault-token
export VAULT__MOUNT_POINT=secret
export VAULT__SECRET_PATHS=myapp/config
```

A secret stores keys with the same names as variables, such as `REDIS__PASSWORD`. A nested object is flattened, so
`{"REDIS": {"PASSWORD": "..."}}` means the same.

When two places set the same value, the first one in this list wins:

1. `customize()`
2. Vault secrets (with several paths, a later path wins)
3. The process environment, including a file loaded with `--env-file`
4. The defaults in your constructor
5. The defaults of the section

A Vault that cannot be reached or refuses the login stops the startup with a `ConfigurationError`. For reading and
writing secrets while the application runs, see the [Vault adapter](adapters/vault.md).

## Testing

Pass the environment to `buildConfig` instead of changing `process.env`, as the examples above do. For a module under
test, you can also create a section and set its fields directly.

## See also

- [Configuration reference](../api_reference/configs.md)
- [Vault adapter](adapters/vault.md)
- [Error handling](error_handling.md)
- [Dependency injection](dependency_injection.md)
