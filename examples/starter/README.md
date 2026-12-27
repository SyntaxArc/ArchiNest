# ArchiNest starter

A user service on NestJS 12, laid out the way ArchiPy lays out a Python service. It is the application that the
[Complete Example](https://syntaxarc.github.io/ArchiNest/getting-started/complete_user_example/) page builds:
PostgreSQL stores the users through TypeORM, Redis caches reads, a registration runs in one transaction and the
linter checks the layers.

## Layout

```text
src/
├── main.ts                          starts the HTTP application
├── app.module.ts                    config, observability, database, Redis, health probes, user module
├── configs/
│   ├── app.config.ts                AppConfig extends BaseConfig
│   └── containers/user.module.ts    wires the user domain
├── models/
│   ├── dtos/user/                   v1/user-domain.dto.ts, user-repository.dto.ts
│   ├── entities/user.entity.ts
│   └── errors/user.errors.ts
├── repositories/user/
│   ├── adapters/                    user-db.adapter.ts, user-cache.adapter.ts
│   └── user.repository.ts
├── logics/user/                     user-registration.logic.ts, user-query.logic.ts
└── controllers/user/v1/             user.controller.ts
test/                                unit tests on the in-memory adapters
features/                            acceptance tests in Gherkin, on PostgreSQL and Redis containers
```

A request goes from the controller to a logic, then to the repository, then to an adapter.
[Project Structure](https://syntaxarc.github.io/ArchiNest/getting-started/project_structure/) explains each layer
and the import rules.

## Run it

You need Node.js 22 or later, and Docker for the two servers.

```bash
npm install
cp .env.example .env
docker compose up -d --wait
npm run build
npm start
```

```bash
curl -i localhost:3000/v1/users -H 'content-type: application/json' -d '{"username":"ada","email":"ada@example.com"}'
curl -i localhost:3000/v1/users/USER_UUID
curl -i 'localhost:3000/v1/users?username=ada'
curl -i localhost:3000/health/ready
```

The first request returns 201 and the user. Sending it again returns 409 with the code `USER_ALREADY_EXISTS`. The
first read of a user fills Redis, and the next reads come from there for an hour.

`.env.example` sets `POSTGRES__SYNCHRONIZE=true`, so the application creates the `users` table when it starts. For
data that you want to keep, turn it off and use
[migrations](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/postgres_typeorm/#migrations).

`docker-compose.yml` binds PostgreSQL and Redis to `127.0.0.1` and uses development passwords. Do not publish these
ports.

While you work on the code, run `npx tsc --watch` in one terminal and `npm run start:dev` in another. The service
restarts when the compiled files change.

## Test it

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests in `test/`. They run the real classes on the in-memory database and Redis, without Docker |
| `npm run test:features` | Acceptance tests in `features/`. They call the HTTP API of the whole application, on PostgreSQL and Redis containers that testcontainers starts |
| `npm run lint` | oxlint with the [architecture rules](https://syntaxarc.github.io/ArchiNest/tutorials/architecture_linting/) |
| `npm run typecheck` | TypeScript over the sources and the tests |
| `npm run verify` | A build, then all of the above |

## Use it for your own service

In this repository, the `@archinest/*` packages come from `file:../../packages/*`. In your own project:

1. Replace each `file:` entry in `package.json` with the version of that package on npm, 0.2.0 or later.
2. Delete the `@archinest/core` line from `overrides` in `package.json`, and delete `.npmrc`.
3. Copy the `user` folders for your own domain, rename them, and import the new module in `app.module.ts`.

To work on the starter inside this repository:

- Build the packages first, with `npm install && npm run build` at the repository root.
- After you rebuild a package, run `rm -rf node_modules/@archinest && npm install` here. npm does not copy a package
  again when its version did not change.
