# ArchiPy parity checklist

What ArchiPy has, and whether ArchiNest has it. A ticked item is in the code; an unticked one is still open. Each item names the ArchiPy source it should follow and the ArchiNest package it belongs in.

Compared against ArchiPy `master` (3b8e4ee, 2026-12-21). The features in `features/` mirror ArchiPy's behave suite for everything below that is done; the description at the top of a feature says which ArchiPy scenarios it leaves out. Feature file names are in brackets.

Priority: **P1** = used by almost every service built on ArchiPy; **P2** = common; **P3** = niche or needs a new adapter package.

## Core (`@archinest/core`)

### Helpers: decorators (`archipy/helpers/decorators`) [decorators.feature]
- [x] **P1** `retry` with a retry policy: attempts, exponential backoff, jitter, retry-on and ignored error types; `ResourceExhaustedError` when the attempts run out (`retry_policy.py`) [retry_decorator_steps]
- [x] **P1** `timeout` for async methods, raising a deadline error (`timeout_limit.py`) [timeout_decorator_steps]
- [x] **P2** `timing` log decorator (`timing_log.py`) [timing_decorator_steps]
- [x] **P2** Deprecation decorators: method/class deprecation warning and deprecation error (`deprecation_warnings.py`, `deprecation_exception.py`) [deprecation_decorators_steps]
- [x] **P3** `singleton` class decorator and singleton metaclass equivalent (`singleton_class.py`, `helpers/metaclasses/singleton.py`) [singleton_metaclass.feature]. It is a plain `Singleton()` class decorator; Nest providers are singletons already.

### Helpers: utils (`archipy/helpers/utils`)
- [x] **P1** `DatetimeUtils`: now/UTC now/epoch, string ↔ date conversions, before/after helpers, `ensureTimezoneAware`, date ranges, Jalali conversion and holiday check (`datetime_utils.py`) [datetime_utils.feature]
- [x] **P1** `StringUtils`: Persian/Arabic text and digit normalisation, English ↔ Persian digits, punctuation and spacing cleanup, masking of emails/phones/URLs, camel ↔ snake case, 3-digit delimiter (`string_utils.py`, `string_utils_constants.py`) [string_utils.feature]
- [x] **P2** `BaseUtils`: Iranian mobile/landline sanitising and validation, national code validation (`base_utils.py`) [base_utils.feature]
- [x] **P2** `FileUtils`: secure (signed, expiring) links and file name validation (`file_utils.py`) [file_utils.feature]
- [x] **P2** `AppUtils` for Nest: `AppUtils.createHttpApp` with CORS, gzip, trusted host, HTTPS redirect, body size and form field limits and error filters; `AppUtils.uniqueRouteId`. OpenTelemetry is not started by the factory: an application imports `@archinest/observability/register` (`app_utils.py`, `_app_fastapi.py`) [app_utils.feature]
- [x] **P2** Server-sent events behind the same CORS, trusted-host and gzip middleware, with an error after the stream has started sent as an error event (`fastapi_sse_steps`) [app_utils.feature]
- [x] **P3** `RateLimitUtils`: window computation shared by HTTP and gRPC limiters (`rate_limit_utils.py`)

### Helpers: errors (`archipy/helpers/errors`) [error_handling.feature]
- [x] **P1** `captureException` helper that records an error on the active span and the logger (`capture.py`)
- [x] **P1** `resolveError`: an ArchiNest error passes through, a validation error becomes INVALID_ARGUMENT or INTERNAL, anything else becomes a generic INTERNAL error. ArchiPy has no table of third-party errors here (`mapping.py`)
- [x] **P1** Validation error formatting: `formatValidationErrors`, `requestValidationError`, the INVALID_ARGUMENT vs INTERNAL rule, never echoing the rejected input (`validation.py`)
- [x] **P2** OpenAPI error response schemas per error type, `getNestExceptionResponses` (`fastapi/openapi.py`, `fastapi/response_dtos.py`)
- [x] **P2** Error message localisation (FA/EN) driven by `LanguageType` (`models/types/language_type.py`)

### Models
- [x] **P1** Range DTOs: integer, decimal, date, datetime and datetime-interval ranges with order checks (`models/dtos/range_dtos.py`) [range_dtos.feature]
- [x] **P1** Search output DTOs: `SearchOutputDto` with results + total, `ExactSearchOutputDto` (`search_output_dto.py`)
- [x] **P2** `ArchivableEntity` and `ArchivableDeletableEntity`, in core, as TypeORM base classes and as Prisma schema fragments (`models/entities/sqlalchemy/base_entities.py`)
- [x] **P2** Admin and manager columns for Prisma (schema fragments) and their attribute interfaces in core
- [x] **P2** TypeORM base classes with admin and manager columns, one for each ArchiPy combination
- [x] **P2** Types: `ActorType`, `OwnerType`, `LanguageType`, `PersianDigitType`, `TimeIntervalUnitType` (`models/types`)
- [x] **P3** Email DTOs and types (`email_dtos.py`, `email_types.py`)
- [x] **P3** `TemporalError` family (`models/errors/temporal_errors.py`)

### Configs (`archipy/configs`) [base_config.feature]
- [x] **P2** `EnvironmentType` with the local/dev/test/production helpers and the log level derived from them; ArchiPy applies no other production checks (`environment_type.py`)
- [x] **P2** Config template / example generator (`config_template.py`)
- [x] **P3** Vault settings source: load secrets from Vault into config sections (`vault_settings_source.py`)
- [x] **P3** Sections `ELASTIC`, `EMAIL`, `GRPC`, `GRPC_RATE_LIMIT`, `KAFKA`, `MINIO`, `PARSIAN_SHAPARAK`, `SAMAN_SHAPARAK`, `VAULT`, the SQL sections and `HTTP` for the Nest server
- [x] **P3** `SCYLLADB` and `TEMPORAL` sections
- [x] **P3** `PAGINATION` section: `MAX_ITEMS` limits `PaginationDto` and the search adapters
- [x] **P3** `COUNT_THRESHOLD` of the SQL sections is filled from `PAGINATION__MAX_ITEMS` when it is unset (`base_config.py`)

## SQL (`@archinest/postgres-prisma`, `@archinest/postgres-typeorm`, `sqlite`, `mysql`, `starrocks`)
- [x] **P1** Several databases in one app: named Nest providers, and `@Atomic('reports')` choosing the database (`session_manager_registry.py`) [sqlalchemy_multiple_databases.feature]
- [x] **P1** Statement, lock and connect timeouts and TLS settings (sslmode, CA, client cert) in `PostgresConfigSection`, for Prisma and TypeORM (`sqlalchemy_timeout_steps`, `sqlalchemy_tls_steps`)
- [x] **P2** `execute` / `scalars` raw-query helpers on the TypeORM adapter port (`adapters/base/sqlalchemy/ports.py`)
- [x] **P2** `execute` / `scalars` on the Prisma `PostgresAdapter`, with bound parameters
- [x] **P2** Query explain helper and count-request optimisation used by search (`mixins.py` `_ExplainJson`, `query_helpers.py`)
- [x] **P2** Database spans for PostgreSQL, MySQL and StarRocks. They come from the instrumentations of the drivers and ORMs (`pg`, `mysql2`, TypeORM, Prisma), not from a span written per adapter call (`atomic_transactions_apm_*`, `adapter_spans_steps`)
- [ ] **P3** SQLite spans: `node:sqlite` has no instrumentation
- [x] **P3** SQLite adapter (in-process tests), MySQL adapter, StarRocks adapter (`packages/sqlite|mysql|starrocks`) [atomic_transactions_sqlite|mysql|starrocks.feature]

## Redis (`@archinest/redis`) [redis_adapter.feature]
- [x] **P1** Streams: XADD/XREAD/XRANGE/XTRIM, consumer groups, pending entries, claim (`adapter_mixins/streams.py`)
- [x] **P2** RediSearch: index schema DTOs, create/alter/drop index, upsert documents, text/KNN/vector-range/hybrid search, aggregate, aliases, query escaping (`search.py`, `models/dtos/redis/search/*`, `models/types/redis_search_types.py`)
- [x] **P2** Spans for Redis commands and search, from the `ioredis` instrumentation (`redis_adapter_apm.feature`)
- [ ] **P3** `FT.HYBRID` with a cursor
- [ ] **P3** Custom command metadata for cluster routing (`redis_capability_steps`)
- [x] **P2** Client-side caching (tracking modes and invalidation) (`redis_capability_steps`)
- [x] **P3** Array commands (`adapter_mixins/arrays.py`)
- [x] **P3** Async scan iterators for keys/sets/hashes/sorted sets (`async_iteration.py`)
- [x] **P3** Sharded pub/sub (SPUBLISH/SSUBSCRIBE), a minimum interval between slot map refreshes, node backup commands (`redis_capability_steps`)
- [ ] **P3** Slot refresh on slot-migration notifications (`redis_capability_steps`)

## Keycloak (`@archinest/keycloak`)
- [x] **P1** Organizations: CRUD, members, invitations, identity providers, organization groups (`_resources/organizations`) [keycloak_adapter_tokens_orgs.feature, keycloak_organization_steps]
- [x] **P1** Fill the gaps in the existing resources:
  - [x] users: federated identities, consents, offline sessions, credential ordering, impersonation, user-profile config, unmanaged attributes
  - [x] groups: by path, children/subgroups, group roles, counts, management permissions
  - [x] roles: composites, update, users/groups with a role, `hasRole`/`hasAnyOfRoles`/`hasAllRoles`, filtered lists, management permissions
  - [x] clients: secrets rotation, example tokens, sessions and offline sessions, installation providers, nodes, management permissions
  - [x] realms: list, events and admin events, localisation, default groups, client policies/profiles/types, partial import/export, SMTP test
  - [x] required actions: register/unregister, priorities, configs
- [x] **P2** Roles by id (`_resources/roles_by_id`) [keycloak_roles_by_id_steps]
- [x] **P2** Client scopes, scope mappings and protocol mappers with typed mapper configs (`client_scopes`, `scope_mappings`, `protocol_mappers`) [keycloak_protocol_mapper_configs.feature, keycloak_typed_mapper_steps, keycloak_mappings_steps]
- [x] **P2** Authorization services: resources, scopes, policies, permissions, evaluation (`_resources/authorization`) [keycloak_authz_extra_steps]
- [x] **P2** UMA protocol: resource sets, permission tickets, policies; RPT requests and permission checks on OIDC (`_protocols/uma`, OIDC `request_rpt`, `check_permissions`) [keycloak_adapter_authn_mappers.feature, keycloak_authz_uma_steps, keycloak_rpt_authzen_steps]
- [x] **P2** OIDC extras: JWT bearer grant, token info, public key and certs (`_protocols/oidc/port.py`)
- [x] **P2** Authentication flows and executions (`_resources/authentication`) [keycloak_adapter_authn_mappers.feature]
- [x] **P2** Identity providers and their mappers (`_resources/identity_providers`)
- [x] **P3** AuthZEN protocol (`_protocols/authzen`)
- [x] **P3** Components, client certificates, client initial access, client registration policy (`_resources/*`)
- [x] **P2** Guards behind an Envoy gateway: the gateway only routes, and the guards verify the bearer token as they do without it (`keycloak_envoy_steps`) [keycloak_auth_guards_cache_envoy.feature]
- [x] **P2** Ownership checks in the guards (`keycloak_ownership_steps`)
- [x] **P2** Spans for Keycloak calls, from the HTTP client instrumentation (`keycloak_adapter_apm.feature`)

## Observability (`@archinest/observability`) [otel.feature, otel_configuration.feature]
- [x] **P1** Adapter spans for SQL, Redis and Keycloak. Their names and attributes are those of the libraries' instrumentations (`adapter_spans_steps`)
- [x] **P2** Metrics push to a Pushgateway (`_otel/metrics_export.py`)
- [x] **P3** Logs path: records of the structured logger reach the OTLP exporter with trace ids [otel.feature] (`_otel/logging_handler.py`)
- [x] **P3** Elastic APM compatibility mode (`elastic_apm_telemetry.feature`)
- [ ] **P3** LLM/agent instrumentation (ArchiPy instruments Pydantic AI). There is no Node counterpart without choosing an agent framework (`pydantic_ai_otel.feature`)

## gRPC (`@archinest/grpc`)
- [x] **P2** Server and client interceptors base (`helpers/interceptors/grpc/base`) [grpc_helpers.feature]
- [x] **P2** Error mapping and abort with trailing metadata (`helpers/errors/grpc`) [error_handling.feature gRPC scenarios]
- [x] **P2** OpenTelemetry metrics interceptor (`interceptors/grpc/otel_metrics`)
- [x] **P2** Rate limit guard with identifiers and stores (`interceptors/grpc/rate_limit`) [grpc_rate_limit.feature]
- [x] **P2** Keycloak auth for gRPC (`keycloak_auth_guards_grpc.feature`)
- [x] **P2** gRPC server and client spans with trace context in metadata, through `@opentelemetry/instrumentation-grpc` [otel.feature and otel_configuration.feature gRPC scenarios]
- [x] **P3** Protobuf DTO base (`models/dtos/base_protobuf_dto.py`), TLS, client compression and streaming helpers [grpc_helpers.feature]
- [ ] **P3** Server response compression: `grpc-js` does not compress responses

## New adapter packages (ArchiPy `packages/*`)
Each needs: port, adapter, mock where ArchiPy has one, config section, Nest module, testcontainers support, features ported from ArchiPy.
- [x] **P2** `@archinest/minio` (S3 object storage, presigned URLs, large uploads) [minio_adapter.feature, fastapi_minio_upload.feature]
- [x] **P2** `@archinest/kafka` (producer, consumer, admin) [kafka_adapters.feature, kafka_clients_spans.feature]
- [x] **P2** Kafka spans from the client's diagnostics channels [kafka_clients_spans.feature, kafka_adapters_apm.feature]
- [x] **P2** `@archinest/email` (SMTP with templates and attachments) [email_adapter.feature]
- [x] **P2** `@archinest/temporal` (client, worker, schedules, tracing) [temporal_adapter.feature, temporal_schedules_errors.feature, temporal_adapter_apm.feature]
- [ ] **P3** Temporal client request metrics: the TypeScript client runs on `grpc-js` and reports no SDK metrics
- [x] **P2** `@archinest/elasticsearch` [elastic_adapter.feature]
- [x] **P3** `@archinest/vault` (KV, leases, transit) [vault_adapter.feature]
- [x] **P3** `@archinest/scylladb` [scylladb_adapter.feature]
- [x] **P3** Iranian payment gateways: `@archinest/parsian-ipg` and `@archinest/saman-ipg` [parsian_ipg_adapter.feature, saman_ipg_adapter.feature]
- [ ] **P3** Check the Parsian message format against the real gateway; it is only tested against a stand-in

## Behaviour inside ported areas
- [x] **P2** JWT: `aud`, `jti` and token version claims, clock skew leeway, required and protected claims, the HS256, HS384 and HS512 algorithms (`jwt_utils.py`) [jwt_utils.feature]
- [x] **P3** TOTP replay guard (`verifyTotpOnce`) and secrets derived from a master key (`totp_utils.py`) [totp_utils.feature]
- [x] **P3** A retryable flag on errors, set on deadlock, serialization and resource exhaustion [database_error_classification.feature]

## Not applicable to ArchiNest
These ArchiPy pieces have no TypeScript counterpart worth building:
- Sync vs async adapter pairs (ArchiNest is async-only).
- Pydantic, SQLAlchemy and redis-py specifics (model validators, ORM session internals, RESP2 negotiation of redis-py).
- Uvicorn runner settings (replaced by the Nest HTTP server settings above).
- Python runtime details checked by `optional_dependencies.feature` (import guards); ArchiNest uses optional peer dependencies instead and already has its own `optional_dependencies.feature`.
