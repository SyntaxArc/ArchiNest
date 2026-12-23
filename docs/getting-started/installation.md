---
title: Installation
description: Requirements, compiler settings and the npm packages of ArchiNest.
---

# Installation

## Requirements

- **Node.js 22 or later.** The test suite runs on Node 22 and 24.
- **NestJS 12.**
- **TypeScript 6** with legacy decorators. The settings are [below](#compiler-settings).
- An **ES module** project is the recommended setup: `"type": "module"` in `package.json`. The packages are ES modules. A
  CommonJS project can load them too, because Node 22.12 and later support `require()` of an ES module.

## Install the core package

```bash
npm install @archinest/core @nestjs/common @nestjs/core @nestjs/platform-express class-validator class-transformer reflect-metadata rxjs
```

!!! note "Before version 0.1.0 is on npm"
    If npm answers with `404 Not Found`, the first release is not published yet. Build the packages from source and
    install them from the folder:

    ```bash
    git clone https://github.com/SyntaxArc/ArchiNest.git
    cd ArchiNest && npm ci && npm run build
    cd ../my-service && npm install --install-links ../ArchiNest/packages/core
    ```

    A package that depends on `@archinest/core` also needs an `overrides` entry in `package.json` that points to the same
    folder. The [starter application](https://github.com/SyntaxArc/ArchiNest/tree/master/examples/starter) shows one.

## Compiler settings

NestJS and TypeORM read decorator metadata, so both decorator options are needed:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "skipLibCheck": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "outDir": "dist"
  }
}
```

With `nodenext`, relative imports carry the `.js` extension: `import { AppConfig } from './app.config.js'`.

!!! warning
    `tsx` and other tools based on esbuild do not emit decorator metadata, so constructor injection fails under them.
    Compile with `tsc` or SWC.

## Packages

Install only what the service uses. `@archinest/core` comes with every package. The last column lists what you add next
to the package itself, apart from NestJS.

| Package | Purpose | Also install |
| --- | --- | --- |
| `@archinest/core` | Configuration, errors, entities, DTOs, helpers, `@Atomic()` | `compression` for gzip responses |
| `@archinest/postgres-prisma` | [PostgreSQL with Prisma](../tutorials/adapters/postgres_prisma.md) | `prisma`, `@prisma/client`, `@prisma/adapter-pg` |
| `@archinest/postgres-typeorm` | [PostgreSQL with TypeORM](../tutorials/adapters/postgres_typeorm.md) | `typeorm`, `pg` |
| `@archinest/mysql` | [MySQL](../tutorials/adapters/mysql.md) | `typeorm` |
| `@archinest/sqlite` | [SQLite](../tutorials/adapters/sqlite.md) | `typeorm` |
| `@archinest/starrocks` | [StarRocks](../tutorials/adapters/starrocks.md) | `typeorm` |
| `@archinest/redis` | [Redis](../tutorials/adapters/redis.md), caching, locks, rate limiting | |
| `@archinest/scylladb` | [ScyllaDB and Cassandra](../tutorials/adapters/scylladb.md) | |
| `@archinest/elasticsearch` | [Elasticsearch](../tutorials/adapters/elasticsearch.md) | |
| `@archinest/kafka` | [Kafka](../tutorials/adapters/kafka.md) | |
| `@archinest/minio` | [S3-compatible storage](../tutorials/adapters/minio.md) | |
| `@archinest/keycloak` | [Keycloak](../tutorials/adapters/keycloak.md) and auth guards | |
| `@archinest/vault` | [Vault](../tutorials/adapters/vault.md) | |
| `@archinest/email` | [SMTP email](../tutorials/adapters/email.md) | `nunjucks` for templates |
| `@archinest/temporal` | [Temporal workflows](../tutorials/adapters/temporal.md) | `@opentelemetry/api` |
| `@archinest/grpc` | [gRPC microservices](../tutorials/grpc.md) | `@nestjs/microservices`; `@archinest/keycloak` for its guards |
| `@archinest/observability` | [Traces, metrics, logs and health](../tutorials/observability.md) | `@opentelemetry/api`; `pino-pretty` for readable local logs |
| `@archinest/parsian-ipg`, `@archinest/saman-ipg` | [Payment gateways](../tutorials/adapters/payment_gateways.md) | |
| `@archinest/lint-config` | [Architecture lint rules](../tutorials/architecture_linting.md) | `oxlint` and three plugins, at exact versions |

All packages share one version number. Keep them on the same version.

## Check the installation

```ts title="check.ts"
import { BaseConfig, buildConfig } from '@archinest/core';

class AppConfig extends BaseConfig {}

const config = buildConfig(AppConfig, { APP__NAME: 'my-service' });
console.log(config.APP.NAME, config.REDIS.PORT);
```

```text title="Output"
my-service 6379
```

## Troubleshooting

| Message | Cause |
| --- | --- |
| `ERR_REQUIRE_ESM` | A CommonJS project runs on Node before 22.12. Update Node, or set `"type": "module"` |
| `Nest can't resolve dependencies of … (?)` | Decorator metadata is missing, or the class was imported with `import type` |
| `ERR_MODULE_NOT_FOUND` for a relative import | The import has no `.js` extension |
| `ConfigError` at startup | An environment variable has a wrong value. The error lists every problem |

## See also

- [Quickstart](quickstart.md)
- [Configuration](../tutorials/config_management.md)
- [Project Structure](project_structure.md)
