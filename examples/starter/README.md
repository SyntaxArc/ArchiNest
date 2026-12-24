# ArchiNest starter

A NestJS 12 application laid out the way ArchiPy lays out a Python service: layer-first, with one-way imports, a unit of work on logics, and the architecture enforced by the linter. It consumes the core, Prisma, TypeORM, Redis, Keycloak and observability packages, and the lint preset.

## Is this for you

Read this before copying the structure.

**This structure is the wrong choice for a single-domain service.** It spreads one domain across six top-level directories, puts a repository and an adapter between a logic and Prisma, and carries three DTO families. That is a deliberate price for enforceable layering across several domains, more than one developer, or teams that move between ArchiPy and NestJS codebases. For one domain and one team, the official NestJS and Prisma recipe, with Prisma types used directly in a service, is simpler and correct.

## What is in it

- A complete `user` domain: entity with a co-located `.prisma` model, the three DTO families, domain errors, adapter, repository, a logic with `@Transactional()` on its write paths, and a versioned controller.
- A minimal `order` domain that reads user data only through `UserLogic`. `UserModule` exports `UserLogic` and nothing else, so `OrderLogic` cannot inject `UserRepository` at runtime, and the linter rejects the import statically.
- Prisma 7 wiring: `prisma.config.ts` with `schema: "src/models"`, model files next to their entities, a driver adapter, an initial SQL migration.
- Enforcement: the lint preset installed and passing, plus `fixtures/violations/`, which must fail. `npm run lint:violations` asserts that, file by file.
- Tests: Vitest unit tests beside the source, and `features/` acceptance tests against a real Postgres started by Testcontainers.

Layout and rules are in `ARCHITECTURE.md`. Naming and style are in `CONVENTIONS.md`.

## Library dependencies

This application lives in `examples/starter` of the ArchiNest repository. To test the current sources, it consumes the packages not from npm but through `file:` dependencies on the repository root:

```
"@archinest/core": "file:../../packages/core"
"@archinest/postgres-prisma": "file:../../packages/postgres-prisma"
"@archinest/lint-config": "file:../../packages/lint-config"
```

In your own project, install the packages from npm with ordinary version ranges, and delete the `overrides` entry and `.npmrc`. Inside this repository:

- Run `npm install && npm run build` at the repository root first.
- `.npmrc` sets `install-links=true`, so npm copies the packages instead of symlinking them. Symlinks would make the library resolve a second copy of `@nestjs/common` from its own `node_modules`.
- `overrides` points the library's own `@archinest/core` dependency at the same local copy, so that npm does not download the published one.
- After rebuilding the library, run `rm -rf node_modules/@archinest && npm install` to refresh the copies. npm does not recopy a package whose version did not change, so a plain `npm install` keeps the stale copies.

## Getting started

Requires Node 22 and, for the acceptance tests, a running Docker daemon.

```
npm install
cp .env.example .env
npm run build
```

Start the local stack, apply the migration and run the app:

```
docker compose up -d --wait
npm run db:migrate
npm start
```

`docker-compose.yml` starts Postgres, Redis, Keycloak (realm `archinest` imported from `docker/keycloak/`), an OpenTelemetry collector and Jaeger (UI on `localhost:16686`). Every port is bound to `127.0.0.1` and the credentials are development defaults, so never publish these ports: a dev stack of this project exposed on `0.0.0.0` was taken over by automated attacks within days.

`npm run db:push` syncs the schema straight from `src/models` without a migration, which is handy for throwaway databases. Both commands and the application read `POSTGRES__*` from the environment or `.env`.

Try it. Get a token for a realm user (`alice` / `alice-pass`, or `admin` / `admin-pass`), then call the API with it:

```
TOKEN=$(curl -s -X POST localhost:3000/v1/auth/token -H 'content-type: application/json' \
  -d '{"username":"alice","password":"alice-pass"}' | jq -r .accessToken)
curl -X POST localhost:3000/v1/users -H 'content-type: application/json' -H "authorization: Bearer $TOKEN" \
  -d '{"email":"ada@example.com","username":"ada_l","password":"correct horse battery"}'
```

`/health/live` and `/health/ready` report liveness and the database and Redis checks.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run build` | `prisma generate`, then `tsc`, then `tsc-alias` to rewrite the `@/` alias |
| `npm run lint` | oxlint with type-aware rules and the architecture preset, then the no-comments check |
| `npm run lint:violations` | Lints `fixtures/violations/` and fails unless every expected rule fires |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run test:features` | Acceptance tests against Testcontainers Postgres |
| `npm run verify` | All of the above in order |

## Notes

- Generated Prisma client output goes to `src/generated`, which is git-ignored and excluded from linting. It is written to `generated/client.ts` on purpose so the preset's `**/generated/client*` restriction catches imports of it from the wrong layer.
- `oxlint` and its plugins are pinned exactly. Its `jsPlugins` API is alpha and outside semver.
- Source files carry no comments. `npm run lint` enforces it.
