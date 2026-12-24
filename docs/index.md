---
title: Get Started
description: Install ArchiNest, build your first NestJS service, and find guides and the API reference.
hide:
  - navigation
  - toc
---

<div class="docs-home" markdown="1">

<div class="docs-home-hero" markdown="1">
<div markdown="1">

# Build with ArchiNest { #get-started }

ArchiPy's layer-first architecture, typed adapters and unit of work for NestJS services.

[Start the quickstart](getting-started/quickstart.md){ .md-button .md-button--primary }

</div>
<div class="docs-home-install" markdown="1">

## Install ArchiNest { #in-30-seconds }

Node.js 22 or later, NestJS 12

```bash
npm install @archinest/core
```

</div>
</div>

<div class="grid cards docs-entry-grid" markdown="1">

-   **[Installation](getting-started/installation.md)**

    Choose packages and set up your project.

-   **[Tutorials](tutorials/index.md)**

    Connect an adapter or add an application feature.

-   **[API Reference](api_reference/index.md)**

    Look up public classes, configuration and helpers.

</div>

<button type="button" class="docs-find" hidden>Search documentation</button>

## Why use ArchiNest?

- Install one package for each integration. The core package needs no driver.
- Validate every setting at startup from environment variables named `SECTION__FIELD`.
- Depend on ports in business logic, and test it with in-memory implementations or real services in containers.
- Open a transaction with `@Transactional()` on a logic method. Prisma and TypeORM work the same way.
- Let the linter reject an import that crosses the layers.

ArchiNest adds more structure than a plain NestJS application needs. It pays off with several domains, more than one
developer, or teams that also work on [ArchiPy](https://github.com/SyntaxArc/ArchiPy) services. For a small service with
one domain, the official NestJS recipes are simpler and correct.

## What ArchiNest offers

| Layer | What it holds | Packages |
| --- | --- | --- |
| **Configs** | One typed section for each integration, Vault as a settings source | `core` |
| **Models** | Entity bases, DTOs, errors with stable codes, shared types | `core` |
| **Helpers** | Retry, timeout and cache decorators, JWT, password, TOTP and date utilities, exception filters | `core`, `observability`, `grpc` |
| **Adapters** | PostgreSQL, MySQL, SQLite, StarRocks, Redis, Kafka, Keycloak, MinIO, ScyllaDB, Elasticsearch, Temporal, Vault, email and payment gateways | one package each |

## Architecture overview

Dependencies point inwards. An adapter may import from any inner layer, and an inner layer never imports from an outer
one:

```mermaid
graph LR
    Adapters -->|imports| Helpers
    Adapters -->|imports| Models
    Adapters -->|imports| Configs
    Helpers -->|imports| Models
    Helpers -->|imports| Configs
    Configs -->|imports| Models
```

[Concepts](getting-started/concepts.md) explains the layers of the library and of an application built on it.

## Next steps

- [Concepts](getting-started/concepts.md): the layers, the ports and the unit of work
- [Project Structure](getting-started/project_structure.md): the folders of an application
- [Complete Example](getting-started/complete_user_example.md): one feature through every layer
- [Coming from ArchiPy](getting-started/from_archipy.md): what each ArchiPy name is called here
- [FAQ](community/faq.md): answers to common questions
- [Contributing](community/contributing.md): set up the repository and send a change

</div>
