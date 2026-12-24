---
title: Contributing
description: Set up the ArchiNest repository, follow its rules, run the tests and send a pull request.
---

# Contributing

## Set up the repository

You need Node.js 22 or later, and Docker for the tests that use real services.

```bash
git clone https://github.com/YOUR-USERNAME/ArchiNest.git
cd ArchiNest
npm ci
npm run build
npm run verify
```

`npm run verify` builds the packages, lints them, checks the types and runs the unit tests. It needs no Docker.

## Where things are

| Path | Contents |
| --- | --- |
| `packages/*` | The published packages |
| `features/` | The Cucumber features and their steps, named like those of ArchiPy |
| `examples/starter` | A complete application built on the packages |
| `docs/`, `overrides/`, `zensical.toml` | This site |
| `scripts/` | The parallel feature runner and the documentation checks |
| `ARCHITECTURE.md` | The rules of the library and why they exist |

## Rules for the code

- Source files carry **no comments**. Names and structure carry the meaning, and `npm run lint` rejects a comment.
- A symbol that works without a driver belongs in `@archinest/core`. Everything else belongs in the package of its driver.
- Application code sees the port. Nothing below `internal/` is exported.
- Driver errors become ArchiNest errors, with the original as `cause`.
- Follow ArchiPy's name, option and behaviour unless NestJS already has a way to do it. Record a difference in the
  README of the package.

## Tests

| Command | What it runs | Docker |
| --- | --- | --- |
| `npm test` | Unit tests | No |
| `npm run test:integration` | Integration tests of the packages | Yes |
| `npm run test:features` | Every feature, one process for each | Yes |
| `npm run test:features -- features/redis_adapter.feature` | One feature | Depends on its tags |

New behaviour needs a scenario in `features/`. When ArchiPy has a scenario for it, use the same title and steps.
[BDD Testing](../tutorials/testing_strategy.md) explains the layout.

## Documentation

The site is built with [Zensical](https://zensical.org). Install it with `pip install -r scripts/docs/requirements.txt`, or
install [uv](https://docs.astral.sh/uv/) and the scripts fetch it.

```bash
npm run build
npm run docs:serve
npm run docs:check
```

The README of a package is its page on npm. Most of them are generated from the tutorial of the package: edit the
tutorial and run `npm run docs:readmes`. The others are written by hand and listed with `guide` instead of `from` in
`scripts/docs/readmes.mjs`.

`docs:serve` shows the site at `localhost:8000`. `docs:check` does what the pipeline does:

- It generates the API reference and fails when a public export is on no page.
- It builds the site and fails on a broken link or heading.
- It fails when the README of a package does not match its tutorial.
- It checks the types of every `ts` code block against the packages, including those in the READMEs.
- It runs each `ts` block that is followed by a `text` block titled `Output` and compares the result.
- It starts the service of the quickstart and compares its answers with the page.

A new export needs a place in `docs/api_reference/`. A line such as `--8<-- "redis/lock.md"` includes everything
exported from `packages/redis/src/lock`.

## Add an adapter

1. Create `packages/<name>` with the layout described in
   [ARCHITECTURE.md](https://github.com/SyntaxArc/ArchiNest/blob/master/ARCHITECTURE.md#extra-package-layout).
2. Add a config section to `@archinest/core` and a field to `BaseConfig`.
3. Write the port, the adapter, the error mapping, and a module with `forRoot`, `forRootAsync` and `forTesting`.
4. Add the package to `workspaces` in `package.json`, after the packages it depends on.
5. Add features that run against the real service in a container, and the group in `.github/workflows/tests.yml`.
6. Add a tutorial, an API page and the navigation entries in `zensical.toml`.

## Pull requests

1. Branch from `master`.
2. Give the commit a plain title in the imperative, such as "Add a fallback sort option to searchPrisma".
3. Run `npm run verify`, the features you touched, and `npm run docs:check`.
4. Open the pull request and fill in the template. The pipeline runs every feature that your change can affect.

## Bugs and ideas

Open an [issue](https://github.com/SyntaxArc/ArchiNest/issues) with the matching template. For a bug, include the
package versions, a small example, what you expected and what happened. Report a vulnerability as described in the
[security policy](security.md).
