# ArchiPy parity checklist

What ArchiPy has that ArchiNest does not have yet. Each item names the ArchiPy source it should follow and the ArchiNest package it belongs in.

Compared against ArchiPy `master` (f204c02, 2026-12-01). The features in `features/` mirror ArchiPy's behave suite for everything below that is already done; each item that gets implemented should also get the matching ArchiPy feature or scenarios (feature file names in brackets).

Priority: **P1** = used by almost every service built on ArchiPy; **P2** = common; **P3** = niche or needs a new adapter package.

## Core (`@archinest/core`)

### Helpers: decorators (`archipy/helpers/decorators`) [decorators.feature]
- [ ] **P1** `retry` with a retry policy: attempts, exponential backoff, jitter, retry-on error types, give-up hook (`retry_policy.py`) [retry_decorator_steps]
- [ ] **P1** `timeout` for async methods, raising a deadline error (`timeout_limit.py`) [timeout_decorator_steps]
- [ ] **P2** `timing` log decorator (`timing_log.py`) [timing_decorator_steps]
- [ ] **P2** Deprecation decorators: method/class deprecation warning and deprecation error (`deprecation_warnings.py`, `deprecation_exception.py`) [deprecation_decorators_steps]
- [ ] **P3** `singleton` class decorator and singleton metaclass equivalent (`singleton_class.py`, `helpers/metaclasses/singleton.py`) [singleton_metaclass.feature]. Nest providers already give singletons, so this may stay a plain helper.

### Helpers: utils (`archipy/helpers/utils`)
- [ ] **P1** `DatetimeUtils`: now/UTC now/epoch, string ↔ date conversions, before/after helpers, `ensureTimezoneAware`, date ranges, Jalali conversion and holiday check (`datetime_utils.py`) [datetime_utils.feature]
- [ ] **P1** `StringUtils`: Persian/Arabic text and digit normalisation, English ↔ Persian digits, punctuation and spacing cleanup, masking of emails/phones/URLs, camel ↔ snake case, 3-digit delimiter (`string_utils.py`, `string_utils_constants.py`) [string_utils.feature]
- [ ] **P2** `BaseUtils`: Iranian mobile/landline sanitising and validation, national code validation (`base_utils.py`) [base_utils.feature, the scenarios marked not applicable today]
- [ ] **P2** `FileUtils`: secure (signed, expiring) links and file name validation (`file_utils.py`) [file_utils.feature]
- [ ] **P2** `AppUtils` for Nest: one factory for the HTTP app with CORS, gzip, trusted host, HTTPS redirect, body size and form field limits, unique route ids, error filters and OpenTelemetry wired in (`app_utils.py`, `_app_fastapi.py`) [app_utils.feature]
- [ ] **P2** Server-sent events helpers with the same CORS/trusted-host/gzip behaviour (`fastapi_sse_steps`) [app_utils.feature]
- [ ] **P3** `RateLimitUtils`: window computation shared by HTTP and gRPC limiters (`rate_limit_utils.py`)

### Helpers: errors (`archipy/helpers/errors`) [error_handling.feature]
- [ ] **P1** `captureException` helper that records an error on the active span and the logger (`capture.py`)
- [ ] **P1** `resolveError` mapping table from third-party errors to ArchiNest errors (`mapping.py`)
- [ ] **P1** Validation error formatting: `formatValidationErrors`, `requestValidation`, the INVALID_ARGUMENT vs INTERNAL rule, never echoing the rejected input (`validation.py`)
- [ ] **P2** OpenAPI error response schemas per error type (`fastapi/openapi.py`, `fastapi/response_dtos.py`) for `@nestjs/swagger`
- [ ] **P2** Error message localisation (FA/EN) driven by `LanguageType` (`models/types/language_type.py`)

### Models
- [ ] **P1** Range DTOs: integer, decimal, date, datetime and datetime-interval ranges with order checks (`models/dtos/range_dtos.py`) [range_dtos.feature]
- [ ] **P1** Search output DTOs: `SearchOutputDto` with results + total, `ExactSearchOutputDto` (`search_output_dto.py`)
- [ ] **P2** Entity mixins beyond Updatable/Deletable: `Archivable`, `Admin`, `Manager` and their combinations (`models/entities/sqlalchemy/base_entities.py`), for both Prisma (schema fragments) and TypeORM (base classes)
- [ ] **P2** Types: `ActorType`, `OwnerType`, `LanguageType`, `PersianDigitType`, `TimeIntervalUnitType` (`models/types`)
- [ ] **P3** Email DTOs and types (`email_dtos.py`, `email_types.py`), needed by the email adapter below
- [ ] **P3** `TemporalError` family (`models/errors/temporal_errors.py`), needed by the Temporal adapter below

### Configs (`archipy/configs`) [base_config.feature]
- [ ] **P2** `EnvironmentType` (local/dev/test/beta/prod) with the production safety checks ArchiPy applies (`environment_type.py`)
- [ ] **P2** Config template / example generator (`config_template.py`)
- [ ] **P3** Vault settings source: load secrets from Vault into config sections (`vault_settings_source.py`)
- [ ] **P3** Sections that come with new adapters: `elasticsearch`, `email`, `grpc`, `kafka`, `minio`, `payment`, `scylladb`, `temporal`, `vault`, plus `general`/`uvicorn` equivalents for the Nest HTTP server

## SQL (`@archinest/postgres-prisma`, `@archinest/postgres-typeorm`)
- [ ] **P1** Several databases of the same type in one app: a session-manager registry keyed by name, `@Atomic('reports')` choosing the database (`session_manager_registry.py`) [sqlalchemy_multiple_databases.feature]
- [ ] **P1** Prisma: statement/lock/connect timeouts and TLS settings (sslmode, CA, client cert) in `PostgresConfigSection`; TypeORM already has them (`sqlalchemy_timeout_steps`, `sqlalchemy_tls_steps`)
- [ ] **P2** `execute` / `scalars` raw-query helpers on the adapter port (`adapters/base/sqlalchemy/ports.py`)
- [ ] **P2** Query explain helper and count-request optimisation used by search (`mixins.py` `_ExplainJson`, `query_helpers.py`)
- [ ] **P2** Adapter spans: one span per adapter call with db.* attributes (`atomic_transactions_apm_*`, `adapter_spans_steps`)
- [ ] **P3** SQLite adapter (in-process tests), MySQL adapter, StarRocks adapter (`packages/sqlite|mysql|starrocks`) [atomic_transactions_sqlite|mysql|starrocks.feature]

## Redis (`@archinest/redis`) [redis_adapter.feature]
- [ ] **P1** Streams: XADD/XREAD/XRANGE/XTRIM, consumer groups, pending entries, claim (`adapter_mixins/streams.py`)
- [ ] **P2** RediSearch: index schema DTOs, create/alter/drop index, upsert documents, text/KNN/vector-range/hybrid search, aggregate, aliases, query escaping (`search.py`, `models/dtos/redis/search/*`, `models/types/redis_search_types.py`)
- [ ] **P2** Adapter spans for Redis commands and search (`redis_adapter_apm.feature`)
- [ ] **P2** Client-side caching (tracking modes and invalidation) (`redis_capability_steps`)
- [ ] **P3** Array commands (`adapter_mixins/arrays.py`)
- [ ] **P3** Async scan iterators for keys/sets/hashes/sorted sets (`async_iteration.py`)
- [ ] **P3** Sharded pub/sub (SPUBLISH/SSUBSCRIBE), slot refresh on maintenance notifications, node backup commands (`redis_capability_steps`)

## Keycloak (`@archinest/keycloak`)
Today ArchiNest covers OIDC tokens, users, groups, clients, realms (read/update/keys), roles, role mappings, sessions, required actions and attack detection, each with fewer methods than ArchiPy.
- [ ] **P1** Organizations: CRUD, members, invitations, identity providers, organization groups (`_resources/organizations`) [keycloak_adapter_tokens_orgs.feature, keycloak_organization_steps]
- [ ] **P1** Fill the gaps in the existing resources:
  - [ ] users: federated identities, consents, offline sessions, credential ordering, impersonation, user-profile config, unmanaged attributes
  - [ ] groups: by path, children/subgroups, group roles, counts, management permissions
  - [ ] roles: composites, update, users/groups with a role, `hasRole`/`hasAnyOfRoles`/`hasAllRoles`, filtered lists, management permissions
  - [ ] clients: secrets rotation, example tokens, sessions and offline sessions, installation providers, nodes, management permissions
  - [ ] realms: list, events and admin events, localisation, default groups, client policies/profiles/types, partial import/export, SMTP test
  - [ ] required actions: register/unregister, priorities, configs
- [ ] **P2** Roles by id (`_resources/roles_by_id`) [keycloak_roles_by_id_steps]
- [ ] **P2** Client scopes, scope mappings and protocol mappers with typed mapper configs (`client_scopes`, `scope_mappings`, `protocol_mappers`) [keycloak_protocol_mapper_configs.feature, keycloak_typed_mapper_steps, keycloak_mappings_steps]
- [ ] **P2** Authorization services: resources, scopes, policies, permissions, evaluation (`_resources/authorization`) [keycloak_authz_extra_steps]
- [ ] **P2** UMA protocol: resource sets, permission tickets, policies; RPT requests and permission checks on OIDC (`_protocols/uma`, OIDC `request_rpt`, `check_permissions`) [keycloak_adapter_authn_mappers.feature, keycloak_authz_uma_steps, keycloak_rpt_authzen_steps]
- [ ] **P2** OIDC extras: JWT bearer grant, token info, public key and certs (`_protocols/oidc/port.py`)
- [ ] **P2** Authentication flows and executions (`_resources/authentication`) [keycloak_adapter_authn_mappers.feature]
- [ ] **P2** Identity providers and their mappers (`_resources/identity_providers`)
- [ ] **P3** AuthZEN protocol (`_protocols/authzen`)
- [ ] **P3** Components, client certificates, client initial access, client registration policy (`_resources/*`)
- [ ] **P2** Envoy ext-authz mode for the guards and header-based identity (`keycloak_envoy_steps`) [keycloak_auth_guards_cache_envoy.feature]
- [ ] **P2** Ownership checks in the guards (`keycloak_ownership_steps`)
- [ ] **P2** Adapter spans for Keycloak calls (`keycloak_adapter_apm.feature`)

## Observability (`@archinest/observability`) [otel.feature, otel_configuration.feature]
- [ ] **P1** Adapter spans shared by SQL, Redis and Keycloak, one convention for span names and attributes (`adapter_spans_steps`)
- [ ] **P2** Metrics push to a Pushgateway (`_otel/metrics_export.py`)
- [ ] **P3** Check the logs path against ArchiPy's logging handler: the OTLP log exporters exist, but there are no scenarios proving the structured logger's records reach them with trace ids (`_otel/logging_handler.py`)
- [ ] **P3** Elastic APM compatibility mode (`elastic_apm_telemetry.feature`)
- [ ] **P3** LLM/agent instrumentation (ArchiPy instruments Pydantic AI; the Node equivalent would wrap the AI SDK in use) (`pydantic_ai_otel.feature`)

## gRPC (new package `@archinest/grpc`)
- [ ] **P2** Server and client interceptors base (`helpers/interceptors/grpc/base`) [grpc_helpers.feature]
- [ ] **P2** Error mapping and abort with trailing metadata (`helpers/errors/grpc`) [error_handling.feature gRPC scenarios]
- [ ] **P2** OpenTelemetry metrics interceptor (`interceptors/grpc/otel_metrics`)
- [ ] **P2** Rate limit interceptor with identifiers and stores (`interceptors/grpc/rate_limit`) [grpc_rate_limit.feature]
- [ ] **P2** Keycloak auth for gRPC (`keycloak_auth_guards_grpc.feature`)
- [ ] **P3** Protobuf DTO base (`models/dtos/base_protobuf_dto.py`), TLS, compression and streaming helpers [grpc_helpers.feature]

## New adapter packages (ArchiPy `packages/*`)
Each needs: port, adapter, mock where ArchiPy has one, config section, Nest module, testcontainers support, features ported from ArchiPy.
- [ ] **P2** `@archinest/minio` (S3 object storage, presigned URLs, large uploads) [minio_adapter.feature, fastapi_minio_upload.feature]
- [ ] **P2** `@archinest/kafka` (producer, consumer, admin, spans) [kafka_adapters.feature, kafka_clients_spans.feature]
- [ ] **P2** `@archinest/email` (SMTP with templates and attachments) [email_adapter.feature]
- [ ] **P2** `@archinest/temporal` (client, worker, schedules, tracing) [temporal_adapter.feature, temporal_schedules_errors.feature]
- [ ] **P2** `@archinest/elasticsearch` [elastic_adapter.feature]
- [ ] **P3** `@archinest/vault` (KV, leases, transit) [vault_adapter.feature]
- [ ] **P3** `@archinest/scylladb` [scylladb_adapter.feature]
- [ ] **P3** Iranian payment gateways: Parsian and Saman IPG [parsian_ipg_adapter.feature, saman_ipg_adapter.feature]

## Not applicable to ArchiNest
These ArchiPy pieces have no TypeScript counterpart worth building:
- Sync vs async adapter pairs (ArchiNest is async-only).
- Pydantic, SQLAlchemy and redis-py specifics (model validators, ORM session internals, RESP2 negotiation of redis-py).
- Uvicorn runner settings (replaced by the Nest HTTP server settings above).
- Python runtime details checked by `optional_dependencies.feature` (import guards); ArchiNest uses optional peer dependencies instead and already has its own `optional_dependencies.feature`.
