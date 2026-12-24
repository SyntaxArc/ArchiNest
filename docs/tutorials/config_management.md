---
title: Configuration Management
description: Define one typed configuration, set it once for the whole service, override it from the environment and load secrets from Vault.
---

# Configuration Management

A service has one configuration: a class that extends `BaseConfig`. You set it once at startup, and every ArchiNest module,
adapter and helper reads its own section from it. No setting is passed from hand to hand.

## Basic configuration

```bash
npm install @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

### Define a configuration

`BaseConfig` already has the application name, the environment, the language and a section for each integration. Your
class changes the defaults and adds what only your service needs.

```ts title="src/configs/app.config.ts"
import { BaseConfig, LanguageType } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'catalog';
  override LANGUAGE = LanguageType.En;
  FEATURED_TAGS: string[] = [];
}
```

### Set it for the whole service

Import `ConfigModule.forRoot(AppConfig)` once, in the root module. It reads the sources, validates the result and makes it
global. The modules after it need no options:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@archinest/core';
import { ElasticsearchModule } from '@archinest/elasticsearch';
import { RedisModule } from '@archinest/redis';
import { AppConfig } from './configs/app.config.js';

@Module({ imports: [ConfigModule.forRoot(AppConfig), RedisModule, ElasticsearchModule] })
export class AppModule {}
```

`RedisModule` reads `REDIS`, `ElasticsearchModule` reads `ELASTIC`, and so on.

### Read it

In a provider, inject your class. The module is global, so no import is needed:

```ts title="src/logics/catalog/catalog.logic.ts"
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../configs/app.config.js';

@Injectable()
export class CatalogLogic {
  constructor(private readonly config: AppConfig) {}

  describe(): string {
    return `${this.config.APP_NAME}: ${this.config.FEATURED_TAGS.join(', ')}`;
  }
}
```

Outside a provider, call `globalConfig()`. On your own class it returns your own type:

```ts
const title = (): string => AppConfig.globalConfig().HTTP.PROJECT_NAME;
```

`ConfigModule` is built on `@nestjs/config`, so its `ConfigService` works too, with paths such as
`configService.get('REDIS.MASTER_HOST')`.

### Without a Nest application

A script or a worker sets the configuration itself. This is ArchiPy's `BaseConfig.set_global`:

```ts title="src/settings.ts"
import { BaseConfig } from '@archinest/core';
import { AppConfig } from './configs/app.config.js';

BaseConfig.setGlobal(new AppConfig());

const current = BaseConfig.globalConfig();
console.log(`Service ${current.HTTP.PROJECT_NAME} on port ${current.HTTP.SERVE_PORT}`);
console.log(`Page limit ${current.PAGINATION.MAX_ITEMS}, count threshold ${current.POSTGRES.COUNT_THRESHOLD}`);
```

```text title="Output"
Service catalog on port 3000
Page limit 10000, count threshold 10000
```

`globalConfig()` throws a `ConfigurationError` when no configuration is set.

## Environment variables

A variable is named after the path of the field, with two underscores between the parts. Run the file above with two
overrides:

```bash
APP_NAME=inventory PAGINATION__MAX_ITEMS=500 node dist/settings.js
```

```text
Service inventory on port 3000
Page limit 500, count threshold 500
```

| Variable | Field |
| --- | --- |
| `APP_NAME` | `config.APP_NAME` |
| `REDIS__MASTER_HOST` | `config.REDIS.MASTER_HOST` |
| `HTTP__CORS__ALLOW_CREDENTIALS` | `config.HTTP.CORS.ALLOW_CREDENTIALS` |
| `AUTH__JWT='{"ALGORITHM":"RS256"}'` | The named fields of `config.AUTH.JWT` |

The type of the default decides how the text is read:

| Default | Accepted text |
| --- | --- |
| string | Used as it is |
| number | Anything `Number()` accepts |
| boolean | `true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off` |
| list | `a,b,c` or a JSON array such as `["a","b"]` |
| object, such as `GRPC.SERVER_OPTIONS` | A JSON object, or `key=value` pairs |

Names are case sensitive, and empty values are ignored. A variable that starts with no section of yours is ignored too, so
unrelated variables of the machine do no harm. Inside a section, a name that matches no field is an error.

`load` takes other sources in place of the environment. This is useful in tests and on this page:

```ts
const config = AppConfig.load({
  env: { FEATURED_TAGS: 'new,sale', HTTP__SERVE_PORT: '9000', POSTGRES__HOST: 'db.example.com' },
});

console.log(config.APP_NAME, config.FEATURED_TAGS, config.HTTP.SERVE_PORT);
console.log(config.POSTGRES.HOST, config.POSTGRES.PORT);
```

```text title="Output"
catalog [ 'new', 'sale' ] 9000
db.example.com 5432
```

## Environment-specific configurations

For local development, put the settings in a file named `.env` in the working directory. ArchiNest reads it without a flag.
Keep it out of version control.

```bash title=".env"
APP_NAME=catalog-dev
ENVIRONMENT=DEV
HTTP__SERVE_PORT=8081
CACHE_HOST=localhost
REDIS__MASTER_HOST=${CACHE_HOST}
```

Use the same class in every deployment and change only the values. A class can name other files in `sources`. A later file
wins, and a missing one is skipped:

```ts
import { BaseConfig } from '@archinest/core';
import type { ConfigSources } from '@archinest/core';

class OrdersConfig extends BaseConfig {
  static override readonly sources: ConfigSources = {
    envFile: ['.env', '.env.local'],
    settingsFile: 'settings.json',
    secretsDir: '/run/secrets',
  };
}
```

`ENVIRONMENT` is one of `LOCAL` (the default), `DEV`, `TEST`, `ALPHA`, `BETA`, `STAGING` and `PRODUCTION`. Functions such as
`isProductionEnvironment` group them:

```ts
import { EnvironmentType, environmentLogLevel, isProductionEnvironment } from '@archinest/core';

for (const environment of [EnvironmentType.Local, EnvironmentType.Beta, EnvironmentType.Production]) {
  console.log(environment, isProductionEnvironment(environment), environmentLogLevel(environment));
}
```

```text title="Output"
LOCAL false debug
BETA false info
PRODUCTION true warn
```

## Nested configurations

Group the settings of one feature in a section: a class with fields and, if you like, a `validate()` method that returns a
list of problems.

```ts title="src/configs/catalog.config.ts"
import { BaseConfig } from '@archinest/core';

export class CatalogConfigSection {
  PAGE_SIZE = 20;

  validate(): string[] {
    return this.PAGE_SIZE >= 1 && this.PAGE_SIZE <= 100 ? [] : ['CATALOG__PAGE_SIZE must be between 1 and 100'];
  }
}

export class CatalogConfig extends BaseConfig {
  CATALOG = new CatalogConfigSection();
}
```

`CATALOG__PAGE_SIZE=25` sets `config.CATALOG.PAGE_SIZE`. A bad value stops the startup with a
[`ConfigError`](../api_reference/configs.md#core.ConfigError) that lists every problem at once:

```ts
import { ConfigError } from '@archinest/core';

try {
  CatalogConfig.load({
    env: {
      ENVIRONMENT: 'prod',
      HTTP__SERVE_PORT: 'http',
      CATALOG__PAGE_SIZE: '500',
      REDIS__HOSTNAME: 'cache.example.com',
    },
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
- ENVIRONMENT must be one of PRODUCTION, STAGING, BETA, ALPHA, TEST, DEV, LOCAL
- CATALOG__PAGE_SIZE must be between 1 and 100
```

## Configuration template

`BaseConfig` includes these sections. Every field and default is in the
[configuration reference](../api_reference/configs.md).

| Field | Used by |
| --- | --- |
| `APP_NAME`, `ENVIRONMENT`, `LANGUAGE` | The whole service |
| `HTTP`, `LOGGING`, `OTEL` | The HTTP server, logging and telemetry |
| `POSTGRES`, `MYSQL`, `SQLITE`, `STARROCKS`, `PAGINATION` | SQL adapters and search |
| `REDIS`, `KAFKA`, `MINIO`, `ELASTIC`, `SCYLLADB`, `EMAIL`, `TEMPORAL` | The adapter of the same name |
| `KEYCLOAK`, `AUTH` | Keycloak, and the JWT, password and TOTP helpers |
| `GRPC`, `GRPC_RATE_LIMIT` | gRPC servers and clients |
| `VAULT` | The Vault adapter and Vault-backed secrets |
| `DATETIME`, `FILE` | The holiday lookup and secure file links |
| `PARSIAN_SHAPARAK`, `SAMAN_SHAPARAK` | Payment gateways |

`APP_NAME` fills `HTTP.PROJECT_NAME`, `OTEL.SERVICE_NAME`, `AUTH.JWT.ISSUER` and `TEMPORAL.CLIENT_IDENTITY`, and
`PAGINATION.MAX_ITEMS` fills the count threshold of the SQL sections. A value you set yourself stays.

[`configTemplate`](../api_reference/configs.md#core.configTemplate) writes every variable with its default. Use it for an
`.env.example` file. Secret fields are printed without a value.

```ts
import { configTemplate } from '@archinest/core';

const lines = configTemplate(CatalogConfig).split('\n');
console.log(lines.filter((line) => /^(ENVIRONMENT|LANGUAGE|CATALOG__|REDIS__MASTER_HOST)/.test(line)).join('\n'));
```

```text title="Output"
ENVIRONMENT=LOCAL
LANGUAGE=FA
REDIS__MASTER_HOST=localhost
CATALOG__PAGE_SIZE=20
```

### customize()

`customize()` runs after the sources are read and validated. Use it for values that follow from other values. What it
assigns wins over the environment and is not validated again.

```ts
import { BaseConfig, isProductionEnvironment } from '@archinest/core';

class ShopConfig extends BaseConfig {
  override customize(): void {
    this.HTTP.DOCS_URL = isProductionEnvironment(this.ENVIRONMENT) ? '' : '/docs';
  }
}

console.log(ShopConfig.load({ env: { ENVIRONMENT: 'DEV' } }).HTTP.DOCS_URL);
```

```text title="Output"
/docs
```

## Configuration in different components

### HTTP application

`AppUtils` takes the port, CORS, body limits and the rest from `HTTP`:

```ts title="src/main.ts"
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
```

### Modules

A plain import reads the global configuration. Use `forRoot` only to add something the configuration cannot hold, such as
the entities of a database:

```ts
import { Module } from '@nestjs/common';
import { SQLiteModule } from '@archinest/sqlite';

@Module({ imports: [SQLiteModule.forRoot({ entities: [] })] })
class DatabaseModule {}
```

To connect to a second server, give `forRoot` a section of its own:

```ts title="src/configs/containers/reports.module.ts"
import { Module } from '@nestjs/common';
import { SQLiteConfigSection } from '@archinest/core';
import { SQLiteModule } from '@archinest/sqlite';

const reports = Object.assign(new SQLiteConfigSection(), { DATABASE: 'reports.db' });

@Module({ imports: [SQLiteModule.forRoot({ name: 'reports', config: reports, entities: [] })] })
export class ReportsModule {}
```

### Adapters without a module

An adapter that you create yourself reads the global configuration too:

```ts
import { RedisAdapter } from '@archinest/redis';

const connect = (): RedisAdapter => new RedisAdapter();
```

## Vault-backed secrets

`BaseConfig` can load KV version 2 secrets from HashiCorp Vault at startup. Set the connection in the environment. No other
code is needed: `ConfigModule.forRoot(AppConfig)` waits for Vault before the first module starts.

```bash
export VAULT__ENABLED=true
export VAULT__ADDR=https://vault.example.com:8200
export VAULT__AUTH_METHOD=token
export VAULT__TOKEN_FILE=/run/secrets/vault-token
export VAULT__MOUNT_POINT=secret
export VAULT__SECRET_PATHS=myapp/config
```

A secret stores keys with the same names as variables, such as `REDIS__PASSWORD`. A nested object means the same:
`{"REDIS": {"PASSWORD": "..."}}`. Reading Vault takes a network call, so a script uses `loadAsync` in place of `load`:

```ts
import { BaseConfig } from '@archinest/core';

const start = async (): Promise<AppConfig> => BaseConfig.setGlobal(await AppConfig.loadAsync());
```

A Vault that cannot be reached or refuses the login stops the startup with a `ConfigurationError`. To read and write
secrets while the application runs, use the [Vault adapter](adapters/vault.md).

### Priority order

When two sources set the same value, the first one in this list wins. The order is ArchiPy's.

1. `customize()`
2. Secret files in `secretsDir`: one file for each variable, named after it
3. Vault, when `VAULT__ENABLED` is true. A later path wins
4. The `archinest` object in `package.json`
5. The JSON file in `settingsFile`
6. The process environment
7. The `.env` file
8. The defaults of your class
9. The defaults of the section

`package.json` and `settings.json` hold nested objects, such as `{"HTTP": {"SERVE_PORT": 8080}}`.

## Secret fields

Fields such as `VAULT.TOKEN`, `EMAIL.PASSWORD` and `AUTH.SECRET_KEY` are not enumerable: `JSON.stringify` and `console.log`
leave them out. Read them by name where you need them.

## Testing

Pass the environment to `load`. It then reads nothing from the machine. `ConfigModule.forRoot` accepts the result:

```ts title="src/catalog.example.ts"
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@archinest/core';
import { AppConfig } from './configs/app.config.js';
import { CatalogLogic } from './logics/catalog/catalog.logic.js';

const module = await Test.createTestingModule({
  imports: [ConfigModule.forRoot(AppConfig.load({ env: { FEATURED_TAGS: 'new,sale' } }))],
  providers: [CatalogLogic],
}).compile();

console.log(module.get(CatalogLogic).describe());
await module.close();
```

```text title="Output"
catalog: new, sale
```

`BaseConfig.clearGlobal()` removes the global configuration after a test.

## Best practices

- Set the configuration once, at the root. Do not call `load` in a module or a provider.
- Use the exact field names of the sections. A new field named `REDIS_HOST` has no effect on the Redis adapter.
- Keep secrets out of the class and out of `.env.example`. Take them from the environment, secret files or Vault.
- Log single fields. A whole section or a connection URL can contain credentials.

## See also

- [Configuration reference](../api_reference/configs.md)
- [Vault adapter](adapters/vault.md)
- [Dependency injection](dependency_injection.md)
- [Coming from ArchiPy](../getting-started/from_archipy.md)
