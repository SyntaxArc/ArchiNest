# Implementation notes

## Version matrix

| Component | Proposal | Installed | Note |
| --- | --- | --- | --- |
| Node | 22 LTS | 22.23.4 | |
| NestJS | 12.1.0 | 12.5.0 | Newer 12.x exists and installs cleanly |
| TypeScript | 6.0.2 | 6.0.3 | Latest on npm is 7.0.2; held at 6 as the proposal requires |
| Prisma and client | 7.10.x | 7.10.1 | `latest` CLI is `8.0.0-rc`; pinned |
| `@prisma/adapter-pg` | | 7.10.1 | Driver adapter used by the spike and integration test |
| `@nestjs-cls/transactional` | | 4.0.2 | |
| `@nestjs-cls/transactional-adapter-prisma` | 2.0.0 | 2.0.2 | Peers: prisma and client `> 4 < 9` |
| `nestjs-cls` | | 7.0.2 | |
| oxlint | pinned exactly | 1.93.0 | |
| `eslint-plugin-boundaries` | 7.2.0 | 7.2.0 | 7.4.3 exists, 7.2.0 kept as proposed |
| `eslint-plugin-import-x` | | 4.18.1 | Loaded as a JS plugin under the alias `import-order` |
| `eslint-import-resolver-typescript` | | 4.4.5 | Needed to resolve `.js` imports to `.ts` and the `@/` alias |
| `oxlint-tsgolint` | | 7.0.2007 | Type-aware rules |
| Vitest | | 5.1.0 | With `unplugin-swc` for decorator metadata |

## Smoke-test spike

Run first, against a real Postgres 17 container, before any package code. A throwaway project with a generated Prisma client (`prisma-client` generator, ESM output, `importFileExtension = "js"`), the `@prisma/adapter-pg` driver adapter, `ClsModule` with `ClsPluginTransactional` and `TransactionalAdapterPrisma`, and a hand-written legacy `@Atomic()` decorator over an abstract runner token.

| Question | Result |
| --- | --- |
| TypeScript 6.0.3 compiles Nest 12.5, Prisma 7.10.1 generated client and the transactional packages with `nodenext`, `strict`, `verbatimModuleSyntax` | Yes, zero errors |
| Compiled output runs as native ESM on Node 22 | Yes |
| Legacy method decorator with `experimentalDecorators` and `emitDecoratorMetadata` works for a custom `@Atomic()` | Yes. Property injection of the runner token on the prototype resolves through Nest DI |
| Nested `@Atomic()` reuses the outer transaction | Yes. An inner write was rolled back when the outer method threw; count was 0 afterwards, 2 after a successful commit |
| Transactional context outside an HTTP request | Works when wrapped in `ClsService.run`; `PostgresAtomicRunner` does this itself when no context is active |
| `oxlint --type-aware` with TypeScript 6 | Works with `oxlint-tsgolint` 7.0.2007; floating promises are reported |

The spike was removed once the same assertions existed as `packages/postgres/test/postgres.integration.spec.ts`.

## Deviations from the proposal

1. **Nest 12.5.0, TypeScript 6.0.3, transactional adapter 2.0.2.** Newer patch or minor releases than the proposal named. Nothing needed an older version.
2. **`PrismaService` is a wrapper, not a subclass of `PrismaClient`.** In Prisma 7 the generated client lives in the application, so a library cannot extend it. `PrismaService<TClient>` holds the client the application constructs and owns the connect and disconnect lifecycle (`OnModuleInit`, `OnApplicationShutdown`). `PostgresModule.forRoot` and `forRootAsync` take that client.
3. **`PostgresAdapter` exposes the ambient client.** It is the analogue of ArchiPy's session registry lookup: `.client` returns the open transaction client, or the plain client outside a transaction.
4. **`PrismaClientRef` abstract class** is the class token handed to the transactional adapter, so no string or symbol token is exposed. It resolves to the same client as `PrismaService.client`.
5. **`PostgresModule` is global and registers `ClsModule`.** `AtomicRunner` has to be visible to every logic, and the transactional plugin is a child of `ClsModule`. An application with its own `ClsModule.forRoot` must reuse the transactional plugin instead of registering two.
6. **Config loader lives in core without `@nestjs/config`.** `buildConfig` is a plain function so core carries no extra dependency. Applications pass it to `ConfigModule.forRoot({ load })` and register the class as a provider as in section 9c. `.env` loading stays with `@nestjs/config`.
7. **Propagation option on `@Atomic()`.** The proposal only required the decorator and token. `AtomicOptions.propagation` is a thin string union mapped onto the seven `@nestjs-cls/transactional` modes. It adds no new behaviour.
8. **Errors take `details` first.** `new UserAlreadyExistsError({ email })`, matching the proposal's example. The code override and cause go in the second argument.
9. **Preset settings are not inherited by oxlint `extends`.** oxlint 1.93 inherits `rules`, `jsPlugins` and `overrides` through `extends` but drops `settings`. The preset therefore works two ways: pass it directly with `-c`, or run `archinest-lint-config` to write an extending config with the boundaries settings copied in. Verified by execution.
10. **Override globs in the preset are `**/src/...`.** oxlint resolves `overrides[].files` relative to the config file, so a bare `src/...` glob in a preset inside `node_modules` never matched. This was a silent failure found while building the fixtures.
11. **Adapter element is listed first with `exclusive`.** In `eslint-plugin-boundaries` 7.2 descriptor matches accumulate and the adapter path also matches the repository pattern. Listing the adapter first with `exclusive: true` stops evaluation. The proposal's ordering (non-domain elements first) is kept, and adapter is added to it.
12. **Element `mode` is not used.** It is deprecated in 7.x. `partialMatch: false` is used instead and patterns carry the capture groups as `(*)`. Entry files (`src/*.ts`) are a `boundaries/files` category rather than an element.
13. **R5 uses `no-restricted-imports` instead of a boundaries module policy.** The module selector (`origin: external`, `dependency: { kind: value }`) did not fire in 7.2.0 under oxlint, tried with several shapes. `no-restricted-imports` with `allowTypeImports` gives the intended value-only restriction. `configs/` is exempt because the application wires the client there, and `@archinest/postgres` is imported by `app.module` and container modules.
14. **R9 and R11 are import-based.** `@Atomic` is blocked by import name outside logics, `ModuleRef` by import name outside adapters. Both can be defeated by aliasing through a re-export; the fixtures document the covered cases.
15. **`typescript/consistent-type-imports` is not enabled.** With `emitDecoratorMetadata`, constructor parameter types must be value imports and that rule reports them. `verbatimModuleSyntax` plus `import-order/consistent-type-specifier-style` cover the intent.
16. **No rule enforces explicit return types or relative-within-layer imports.** Both are listed in section 11. oxlint 1.93 has no rule for the first that is usable without false positives on Nest classes, and the second has no reliable static definition of a layer boundary beyond what boundaries already checks. They remain conventions.
17. **Violations fixture lives in `packages/lint-config/fixtures/violations`** as in the library tree, alongside a `clean` fixture that must pass.
18. **Integration test is gated.** It needs Postgres and a generated client, so it runs only when `ARCHINEST_TEST_DATABASE_URL` is set. `npm run test:integration` prepares the client and schema first.

## @archinest/keycloak

Built against Keycloak 26.8.2 (`quay.io/keycloak/keycloak:26.8.2`, `start-dev` with a realm import). Runtime dependency: `jose` 6.2.17. No Keycloak SDK.

| Question | Result |
| --- | --- |
| Plain HTTP over a Keycloak SDK | Yes. `node:http` and `node:https` cover form and JSON bodies, TLS options and timeouts; an SDK would add no capability and a heavy dependency |
| Integration run against a real server | Yes. 29 tests against Keycloak 26.8.2 passed; the container was stopped afterwards |
| Admin API with a realm-issued service account token | Only with the `kc-admin-api` client scope on the admin client. Without it every call is 401 (`Token is missing the required admin API scope` in the server log). Found by running it |
| Introspection | Needs the introspecting client in the token audience |

### Deviations and decisions

1. **One package carries the adapter and the auth utilities.** `JwtUtils`, `PasswordUtils` and `TotpUtils` plus `AuthConfigSection` ship in `@archinest/keycloak` because the brief paired them with the adapter. They do not depend on Keycloak and can move to core or their own package.
2. **`KeycloakConfigSection` and `AuthConfigSection` are not added to core's `BaseConfig`.** Core stays dependency free and unaware of extras. The application adds `KEYCLOAK = new KeycloakConfigSection()` as a field of its own config class; env loading and validation work unchanged. Same pattern as `POSTGRES` would suit an eventual core move.
3. **Admin client settings are separate from the application client.** `ADMIN_REALM`, `ADMIN_CLIENT_ID`, `ADMIN_CLIENT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, with a fallback to the application client's service account. ArchiPy uses one client.
4. **TLS is expressed as `VERIFY_SSL` plus `CA_FILE`**, where ArchiPy overloads `VERIFY_SSL` with a path. Config coercion is by default type, so a boolean cannot also hold a path.
5. **`TIMEOUT_SECONDS`** replaces ArchiPy's `TIMEOUT`, naming the unit. There is no proxy or pool option: Nest applications set proxies through the runtime environment, and keep-alive agents are always on.
6. **The issuer is enforced by default**, derived from `SERVER_URL` and `REALM`. ArchiPy only warns when no expected issuer is configured. Set `VERIFY_ISSUER=false` or `EXPECTED_ISSUER` behind a proxy with another public hostname. `typ` must be `Bearer` always, which rejects ID and refresh tokens.
7. **Only asymmetric algorithms are accepted for Keycloak tokens**, so `alg=none` and HS256 key confusion are impossible.
8. **Two errors beyond the five named in the brief.** `KeycloakBadRequestError` extends core `InvalidArgumentError` for 400 and unknown audiences; `KeycloakResourceExistsError` extends `AlreadyExistsError` for 409 on create, while other 409s use `ConflictError`.
9. **429 and 503 map to `InternalError` (HTTP 500)** with codes `KEYCLOAK_RATE_LIMITED` and `KEYCLOAK_UNAVAILABLE`. Core has no rate limit or service unavailable error. See needed core changes below.
10. **Not ported from ArchiPy**: client scopes and mappers, organizations, identity providers, authentication flows, UMA and authorization services, AuthZEN, components, realm import and export, initial access tokens, cache clearing, JWT bearer grant. The brief named users, roles, groups, sessions, required actions, email actions, clients and realm basics. The adapter also has no sync/async split, no gRPC guard, and no `AuthContextManager`: `request.user` and `@CurrentUser()` take its place.
11. **No result DTO layer.** Responses are typed interfaces with an index signature so unknown Keycloak fields are kept. ArchiPy wraps each in a pydantic DTO and returns create, update, delete and assign result DTOs; here writes return `void` or the new id.
12. **No response caching of users or roles.** Only the JWKS, the client uuid lookup and optional introspection results are cached. ArchiPy caches user details for five minutes.
13. **Guards are HTTP only** and fail closed on other context types.
14. **`KeycloakMock` stores passwords in plain text** and validates tokens with the production verifier. `introspectToken` reports inactive for revoked tokens and ended sessions, which the local verifier does not notice, matching real behaviour.
15. **Unit tests use a fake HTTP server, not mocked fetch.** The adapter runs its real transport in them.

### Needed core changes

- A rate limit error (429) and a service unavailable error (503) in the taxonomy, so Keycloak 429 and 503 stop mapping to a generic 500. Until then the `KEYCLOAK_RATE_LIMITED` and `KEYCLOAK_UNAVAILABLE` codes carry the distinction.
- Optionally `KEYCLOAK` and `AUTH` fields on `BaseConfig` if the project wants them in every app.

### Needed lint changes

None. The root `lint` script and `scripts/check-no-comments.mjs` gained the `packages/keycloak` paths, and the root `package.json` gained the workspace and `test:integration:keycloak`.

## Not done, by scope

Everything under "Not in v0.1" in the proposal, plus the starter application, which is a separate repository.
