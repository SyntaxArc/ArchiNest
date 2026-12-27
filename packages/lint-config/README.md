<!-- Generated from docs/tutorials/architecture_linting.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/lint-config

`@archinest/lint-config` is a preset for [oxlint](https://oxc.rs) that rejects imports which break the layers of an
application: a controller that reaches a repository, a logic that throws an HTTP exception, or a repository of one
domain that uses another's. The rule numbers are listed in the
[Lint Config reference](https://syntaxarc.github.io/ArchiNest/api_reference/architecture_linting/).

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/architecture_linting/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/architecture_linting/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later.

## Installation

```bash
npm install --save-dev @archinest/lint-config oxlint@1.99.0 eslint-plugin-boundaries@7.4.5 \
  eslint-plugin-import-x@4.20.4 eslint-import-resolver-typescript@4.4.6
```

The versions are exact because the preset relies on the plugin interfaces, and oxlint's JavaScript plugin API is not
covered by its semantic versioning.

## Configuration

```bash
npx archinest-lint-config
npx oxlint src
```

The command writes `.oxlintrc.json`. Pass a path to write another file. The file extends the preset and repeats its
`settings`, because oxlint does not inherit `settings` through `extends`. Run the command again after you upgrade the
preset, and then add your own entries back.

`.oxlintrc.json`

```json
{
  "extends": ["node_modules/@archinest/lint-config/oxlintrc.base.json"],
  "ignorePatterns": ["src/generated/**"],
  "settings": {}
}
```

The `settings` object is shortened here. Keep the generated one, and add `ignorePatterns` for generated code.

The preset expects the folders of [Project Structure](https://syntaxarc.github.io/ArchiNest/getting-started/project_structure/): `src/configs`,
`src/models`, `src/helpers` and `src/{controllers,logics,repositories}/{domain}`. A file elsewhere under `src/`, other
than the files directly in it, is reported as unknown.

## What the rules forbid

Each example shows the import that fails and a correct version. Paths are relative to the project root.

### Controllers call logics (R2)

```typescript
// src/controllers/user/v1/user.controller.ts
import { UserRepository } from '../../../repositories/user/user.repository.js';
```

```typescript
// src/controllers/user/v1/user.controller.ts
import { UserLogic } from '../../../logics/user/user.logic.js';
```

### A domain stays behind its logic (R3, R4)

```typescript
// src/logics/order/order.logic.ts
import { UserRepository } from '../../repositories/user/user.repository.js';
```

```typescript
// src/logics/order/order.logic.ts
import { UserLogic } from '../user/user.logic.js';
```

A logic may not import an adapter either, of any domain. A repository may not import a logic, a controller or another
domain's repository.

### Models and helpers stay at the bottom (R1, R7)

```typescript
// src/models/dtos/user/user-repository.dto.ts
import { UserLogic } from '../../../logics/user/user.logic.js';
```

```typescript
// src/models/dtos/user/user-repository.dto.ts
import type { User } from '../../entities/user.entity.js';
```

Helpers may not import repositories, logics or controllers, and may not import I/O modules such as `node:fs`,
`node:http` or `undici`. Read the file in an adapter and pass the content to the helper.

### Only adapters and wiring use clients (R5)

```typescript
// src/repositories/user/user.repository.ts
import { RedisPort } from '@archinest/redis';
```

```typescript
// src/repositories/user/adapters/user-cache.adapter.ts
import { RedisPort } from '@archinest/redis';
```

The restricted imports are Prisma, a generated Prisma client, `pg`, `typeorm`, `ioredis`,
`@archinest/postgres-prisma`, `@archinest/postgres-typeorm` and `@archinest/redis`. `import type` is allowed
everywhere. The wiring may import them too: `src/configs/` and the files directly under `src/`, so `app.module.ts`
imports `TypeOrmModule` and `RedisModule` like any Nest application. Entities are the other exception, as in ArchiPy,
where an entity is the ORM class: files under `src/models/entities/` may import `typeorm` and
`@archinest/postgres-typeorm`, so an entity uses `@Entity()`, `@Column()` and the entity base classes. Packages that
are not in the list, such as the Kafka or SQLite adapters, are not checked by this rule.

### Logics know nothing about transport (R6)

```typescript
// src/logics/user/user.logic.ts
import { NotFoundException } from '@nestjs/common';
```

```typescript
// src/logics/user/user.logic.ts
import { NotFoundError } from '@archinest/core';
```

### The unit of work belongs to logics (R9)

```typescript
// src/controllers/user/v1/user.controller.ts
import { Transactional } from '@archinest/core';
```

```typescript
// src/logics/user/user.logic.ts
import { Transactional } from '@archinest/core';
```

### Dependencies are visible (R11)

```typescript
// src/logics/user/user.logic.ts
constructor(@Inject('USER_REPOSITORY') private readonly users: UserRepository) {}
```

```typescript
// src/logics/user/user.logic.ts
constructor(private readonly users: UserRepository) {}
```

String and symbol tokens, in `@Inject` or in `provide`, and `ModuleRef` are allowed only in adapters.

### Environment and cycles (R8, R10)

```typescript
// src/logics/user/user.logic.ts
const limit = Number(process.env.USER_LIMIT);
```

```typescript
// src/logics/user/user.logic.ts
constructor(private readonly config: AppConfig) {}
```

`process.env` is allowed only under `src/configs/`. A circular import is an error even when it is made of type imports.

## Running it in CI

`package.json`

```json
{
  "scripts": {
    "lint": "oxlint src"
  }
}
```

The preset also turns on oxlint's correctness rules and checks import order. The starter application adds type-aware
rules with `oxlint --type-aware`, which needs `oxlint-tsgolint`. The package itself is tested against a folder of clean
files that must pass and a folder of violations that must fail, so a broken preset cannot pass unnoticed.

## Limits

The linter reads imports. It cannot see a dependency reached through a computed `import()`. Nest module exports catch
cross-domain injection at runtime, so export only the logic from a domain module.

## See also

- [Lint Config reference](https://syntaxarc.github.io/ArchiNest/api_reference/architecture_linting/)
- [Project Structure](https://syntaxarc.github.io/ArchiNest/getting-started/project_structure/)
- [Dependency Injection](https://syntaxarc.github.io/ArchiNest/tutorials/dependency_injection/)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
