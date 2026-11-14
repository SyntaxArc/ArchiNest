# ArchiNest architecture

ArchiNest is ArchiPy's architecture expressed in NestJS. The rule that governs every decision: if Nest already has a primitive, ArchiNest configures it and does not wrap it.

## Vocabulary

The tree is layer-first. A domain is a path segment under a layer, never a top-level folder.

| Directory | Role | ArchiPy |
| --- | --- | --- |
| `configs/` | Configuration and DI wiring | `configs/` |
| `configs/containers/` | One Nest module per domain | `containers.py` |
| `models/` | Data structures: dtos, entities, errors, types | `models/` |
| `repositories/{domain}/` | Data access orchestration | `repositories/` |
| `repositories/{domain}/adapters/` | Infrastructure boundary | `adapters/` under repositories |
| `logics/{domain}/` | Business rules and the unit of work | `logics/` |
| `controllers/{domain}/v{n}/` | Thin versioned transport | `services/` |
| `helpers/` | Pure utilities, decorators, interceptors | `helpers/` |
| `features/` | Acceptance tests at the project root | `features/` |

The one deliberate rename is `services/` to `controllers/`. The word service means business logic to a Nest developer and transport to an ArchiPy developer. Nothing in ArchiNest is named service, so nothing needs disambiguating.

## Call flow

```
controllers -> logics -> repositories -> adapters -> library
```

Nothing points upward. The single permitted cross-domain edge is logic to logic. A logic may never call another domain's repository.

## Import rules

| Rule | Statement | Enforced by |
| --- | --- | --- |
| R1 | `models/` imports nothing from repositories, logics or controllers | boundaries policy |
| R2 | `controllers/` imports logics, never repositories | boundaries policy |
| R3 | `logics/` imports repositories of its own domain only, and other domains' logics | boundaries policy with a captured domain |
| R4 | `repositories/` imports neither logics nor controllers, nor another domain's repositories | boundaries policy |
| R5 | Only `repositories/*/adapters` and `configs/` may import Prisma or `@archinest/postgres-prisma` as a value | `no-restricted-imports` with type imports allowed |
| R6 | `logics/` import no HTTP exceptions or transport types | `no-restricted-imports` |
| R7 | `helpers/` construct no adapters and perform no I/O | boundaries policy and `no-restricted-imports` |
| R8 | No `process.env` outside `configs/` | `node/no-process-env` |
| R9 | `@Atomic()` appears only in `logics/` | `no-restricted-imports` on the name `Atomic` |
| R10 | No circular dependencies, including type-only cycles | `import/no-cycle` with `ignoreTypes: false` |
| R11 | No string or symbol DI tokens and no `ModuleRef` outside adapters | local `archinest/no-string-di-token` rule and `no-restricted-imports` |

Unclassified files fail through `boundaries/no-unknown-files`. Import order is enforced as builtin, external, `@archinest/*`, `@/` alias, relative.

### The gap no static tool closes

Nest's DI escape hatches defeat every import analyzer. `@Inject('TOKEN')`, `ModuleRef.get()` and computed dynamic `import()` let one domain obtain another's repository with no import statement crossing the boundary. R11 narrows this for string and symbol tokens and `ModuleRef`. Computed dynamic `import()` is not caught. At runtime, module encapsulation closes the rest: a domain module exports only its logic, so no other module can inject its repository.

### Self-testing fixtures

`packages/lint-config/fixtures/clean` must lint with zero diagnostics. `packages/lint-config/fixtures/violations` holds one file per rule, and `expectations.json` lists the rule code and message fragment each file must trigger. The check fails when a violating file stops failing, when an unexpected file starts failing, or when the clean fixture reports anything. This turns a silently broken preset into a failed build. Run it with `npm run check -w @archinest/lint-config`; it also runs as part of `npm test`.

Silent-failure traps the fixtures guard against: oxlint `plugins` overwriting defaults, `no-unknown-files` left as a warning, `import/no-cycle` ignoring types, element order, and the alpha `jsPlugins` API changing under an unpinned version.

## The unit of work

`@Atomic()` and the `AtomicRunner` abstract class live in `@archinest/core`. They know nothing about databases.

```
@Atomic()  ->  AtomicRunner.run(work, options)  ->  PostgresAtomicRunner  ->  TransactionHost.withTransaction
```

The decorator is a legacy method decorator. It adds a property injection for `AtomicRunner` on the class prototype and wraps the method, so any provider class with a decorated method receives the runner from the container without a constructor parameter. When no runner is provided it throws a clear error at call time.

`PostgresAtomicRunner` maps the seven propagation modes onto `@nestjs-cls/transactional`. The default is `required`: reuse the open transaction, create one only if none exists. A logic calling another logic therefore never opens a second transaction. Repositories resolve the ambient client through `PostgresAdapter.client`, which returns the open transaction client or the plain client when none is open.

The transactional wrapper is confined to `@archinest/postgres-prisma`, so a change in the upstream package or in Prisma only touches that package.

## Configuration

`BaseConfig` composes four sections: `APP`, `HTTP`, `POSTGRES`, `LOGGING`. An application extends it and overrides `customize()`.

`buildConfig(ConfigClass, env)` does three things in order: instantiate the class with its defaults, apply `SECTION__FIELD` variables, then call `customize()`. Values are coerced by the type of the default. Unknown fields inside a known section, unparsable numbers and booleans, and values rejected by a section's `validate()` are collected and thrown together as one `ConfigError`. Variables whose first segment is not a section are ignored, so ambient variables never break startup.

`process.env` is read in exactly one place, the default argument of `buildConfig`. Applications register the config class as its own provider with `useFactory: () => buildConfig(AppConfig)`, which keeps it overridable in `Test.createTestingModule`.

## Entities, errors and DTOs

Three entity bases replace ArchiPy's nineteen: `BaseEntity`, `UpdatableEntity`, `DeletableEntity`. An entity is built by an adapter from a full row on the write path. Read paths return response DTOs, so an entity is never built from a partial select.

Eight concrete errors cover the taxonomy. Each has a stable `code` and an `httpStatus`. A domain error subclasses the closest one and overrides the code. Adapters map driver errors to domain errors and keep the original as `cause`. Logics throw domain errors. Controllers never catch.

`DomainExceptionFilter` maps a `BaseError` to `{ statusCode, code, message, details? }`. Server errors never expose their message or details.

`BaseDto` gives DTO classes `from`, `validate`, `toPlain` and `toJSON`. `DTO_VALIDATION_DEFAULTS` holds the options to hand to Nest's `ValidationPipe`.

## What is deliberately absent

No `BaseService`, `BaseController`, `BaseRepository` or generic `Repository<T>`. No CQRS, event bus or Result type. No wrappers around Nest's own decorators. No i18n message pair on errors, because translation belongs at the edge.

## Known limits

- oxlint `jsPlugins` is alpha and outside semver. Pin `oxlint` exactly.
- The generated Prisma client is a separate import path per application, so R5 cannot name it. Applications add their generated path to the restricted patterns of their own config if they want the same guarantee.
- `eslint-plugin-boundaries` matches only imports it can resolve. The TypeScript resolver handles `.js` extensions and the `@/` alias from the nearest `tsconfig.json`.
