Feature: Optional dependencies
  Modules that are imported without an extra must not fail when the optional dependency is missing.
  Mirrors ArchiPy optional_dependencies.feature. ArchiPy keeps its extras optional by importing them lazily. ArchiNest keeps them optional by splitting the code into packages: the core package knows no other ArchiNest package, and each integration package declares its driver or SDK as a dependency or a peer dependency.
  Not applicable from ArchiPy: the email adapter without jinja2, the PostgreSQL binary distribution, the framework on demand scenarios for FastAPI and gRPC, the greenlet extra of the async SQLAlchemy packages, the Python 3.15 lazy import scenarios, the cache extra scenarios, the global configuration provider scenario and the client construction scenarios (ArchiNest has no extras; core loads its optional peers, OpenTelemetry for captureException and compression for the GZip middleware, only when they are first used, and its adapters are covered by their own features).

  Scenario: Core is usable without any integration package
    When the core package is imported in a fresh process
    Then the process should not have loaded any of the packages "@archinest/keycloak, @archinest/redis, @archinest/observability, @archinest/postgres-prisma, @archinest/postgres-typeorm, ioredis, typeorm, @prisma/client"

  Scenario: Error models are usable without transport SDKs
    When the core package is imported in a fresh process
    Then the process should not have loaded any of the packages "@grpc/grpc-js, ioredis, @opentelemetry/api, kafkajs"
    And the core error classes should be constructible in the fresh process

  Scenario Outline: The <package> package builds on core and declares its own driver
    Then the <package> package should depend on "@archinest/core"
    And the <package> package should depend on "<driver>"
    And the core package should not depend on "<driver>"

    Examples:
      | package          | driver                   |
      | redis            | ioredis                  |
      | postgres-typeorm | typeorm                  |
      | postgres-prisma  | @prisma/client           |
      | observability    | @opentelemetry/sdk-trace |

  Scenario Outline: The observability package treats <name> as an optional peer dependency
    Then the observability package should declare "<name>" as an optional peer dependency

    Examples:
      | name                                   |
      | pino-pretty                            |
      | @prisma/instrumentation                |
      | @opentelemetry/instrumentation-typeorm |
