# ArchiPy parity checklist

What ArchiPy has, and whether ArchiNest has it. A ticked item is in the code; an unticked one is still open. Each item names the ArchiPy source it should follow and the ArchiNest package it belongs in.

Compared against ArchiPy 6.3.0 (cff1266, 2026-12-26), most recently on 2026-12-27. The features in `features/` mirror ArchiPy's behave suite for everything below that is done; the description at the top of a feature says which ArchiPy scenarios it leaves out. Feature file names are in brackets.

Priority: **P1** = used by almost every service built on ArchiPy; **P2** = common; **P3** = niche or needs a new adapter package.

## Fourth comparison: OpenTelemetry and the exporters (2026-12-27)

`@archinest/observability` was read next to ArchiPy's `helpers/utils/_otel` and `otel_utils.py`, setting by setting, and then run on real applications: NestJS on Express, NestJS on Fastify, a Nest application context and a plain Node process. Every exporter setting was checked on the wire against collectors in the test process, over gRPC, HTTP protobuf and HTTP JSON, with TLS, mutual TLS, gzip and timeouts.

- [x] **OTEL-1 P1** Standard `OTEL_*` variables by ArchiPy's rules: only with `USE_STANDARD_ENV`, applied when the configuration loads, never over a setting that was set, lower-case header names with URL-decoded values, the sampler argument only with a ratio sampler from the environment, a warning for a value that cannot be used, and every variable ignored when they are valid alone but not together (`_otel/env.py`)
- [x] **OTEL-2 P1** `OTEL_SDK_DISABLED` is honoured only with `USE_STANDARD_ENV`, and then it also beats an explicit `IS_ENABLED` (`_otel/env.py`)
- [x] **OTEL-3 P1** Resource precedence: detectors, then `telemetry.sdk.*`, then `OTEL_RESOURCE_ATTRIBUTES` and `OTEL_SERVICE_NAME`, then `RESOURCE_ATTRIBUTES`, then the named settings. The resource variable is no longer copied into the setting (`_otel/resource.py`)
- [x] **OTEL-4 P1** Exporters send what the section says. Credentials, timeout, compression and headers are passed explicitly, and the standard exporter variables do not reach an exporter without the switch (`_otel/exporters.py`)
- [x] **OTEL-5 P2** Per-signal headers are optional: unset falls back to the shared headers, an empty object sends none. The Temporal runtime metrics follow the same rule (`configs/sections/otel.py`)
- [x] **OTEL-6 P2** Metric status as in ArchiPy: `ok` for a handled client error without `error.type`, `error` and `cancelled` with it. `error.type` is the error code or the class name, and a span status description is cut to 256 characters (`_otel/decorators.py`)
- [x] **OTEL-7 P2** Shutting down never fails: a last batch that cannot be delivered is a warning, and the exporters are closed after it (`otel_utils.py`)
- [x] **OTEL-8 P2** The Pushgateway `instance` label is `POD_NAME`, then `HOSTNAME` (`_otel/metrics_export.py`)
- [x] **OTEL-9 P2** Scenarios of otel_configuration.feature and otel.feature that were left out are mirrored: the sampler of the tracer provider, the batch processor, compression on the wire, a full default batch under the gRPC message limit, values that are invalid together, the queue size that shrinks the batch size, cancellation, a failing metric instrument and the metric cardinality limit
- [x] **OTEL-10 P1** The same telemetry on Express and Fastify, in an application context and in plain Node, tested on running applications (`packages/observability/test/platforms.spec.ts`), and gRPC, TLS, mutual TLS, gzip and timeouts tested against collectors in the test process (`packages/observability/test/otlp-grpc.spec.ts`)
- [ ] **OTEL-11 P3** `AppUtils.createHttpApp` creates Express applications only. With Fastify the application is created with `NestFactory` and `FastifyAdapter`

Where ArchiNest differs from ArchiPy on purpose: `/v1/<signal>` is always appended to a shared HTTP endpoint; `OTEL_EXPORTER_OTLP_TIMEOUT` is in milliseconds, as the OpenTelemetry specification says; `http/json` is a third protocol; the HTTP duration metric comes from an interceptor, because the Node HTTP instrumentation does not know the Nest exception filter; an `HttpException` below status 500 is a handled client error like a domain error; the SDK shuts down when the application closes; the `env` resource detector is accepted and adds nothing, because the resource variables are always read.

## Third comparison and ease of use review (2026-12-26)

ArchiPy published 6.3.0 (cff1266) on 2026-12-26. This round applied its changes and then read ArchiNest as a new developer would: the quickstart, the starter and each module next to ArchiPy's own examples. The second list holds every place where ArchiNest needed more code than ArchiPy or than plain NestJS.

### ArchiPy 6.3.0
- [x] **V630-1 P2** MinIO keepalive probes: `TCP_KEEPALIVE_IDLE`, `TCP_KEEPALIVE_INTERVAL` and `TCP_KEEPALIVE_COUNT` (`configs/sections/minio.py`)
- [x] **V630-2 P2** A URL attachment is checked against the size limit before each downloaded chunk is kept, and a truncated gzip response is rejected (`adapters/email/adapters.py`)
- [x] **V630-3 P3** Test images: Keycloak 26.8.4 and Vault 2.2.3

### Ease of use
- [x] **EASY-1 P1** Redis commands are methods of the adapter, `redis.get(key)` instead of `redis.strings.get(key)`, as in ArchiPy and ioredis. The same holds for the mock, pipelines and watch scopes
- [x] **EASY-2 P1** An error class declares `code`, `messageEn`, `messageFa`, `httpStatus` and `grpcStatus`, as in ArchiPy, so an application error brings its own Persian message (`models/errors/base_error.py`)
- [x] **EASY-3 P1** `create(User, { email })` and `bulkCreate(User, [...])` on the SQL adapters take plain values, so no entity is assembled by hand
- [x] **EASY-4 P1** Entities are ORM classes in `models/entities`, as in ArchiPy. The lint preset allows TypeORM and the entity base classes there
- [x] **EASY-5 P2** Health checks take adapters directly: `HealthModule.register({ readiness: [TypeOrmAdapter, RedisAdapter] })`
- [x] **EASY-6 P2** `@Public()` is in core, and the health routes are public without extra code
- [x] **EASY-7 P2** `ObservabilityModule` installs the structured logger, so `main.ts` has no logger lines
- [x] **EASY-8 P1** The starter follows ArchiPy's user example: one database, plain modules, `AppUtils` for the bootstrap and the framework's own helpers

## Second comparison (2026-12-24)

The first comparison went by feature. This one went file by file through ArchiPy 6.2.10 (3b8e4ee, still its latest version) and compared defaults and failure behaviour too. Everything it found is listed here; an item is ticked when the code and its tests are in.

### Configuration
- [x] **CFG-1 P1** One global configuration, `BaseConfig.setGlobal()` and `BaseConfig.globalConfig()`, that every adapter and module reads when it is given no config. `buildConfig` goes away (`configs/base_config.py`)
- [x] **CFG-2 P1** Every module works as a plain import, `imports: [ElasticsearchModule]`. `forRoot` stays for real options such as entities, topics or guards. The Prisma module always needs it, because the generated client is the application's own
- [x] **CFG-3 P1** A global `ConfigModule` in the style of `@nestjs/config`, which it uses, so `ConfigService` reads the same values
- [x] **CFG-4 P1** Sources in ArchiPy's order: secret files, Vault, `package.json` (ArchiPy: `pyproject.toml`), a settings file (JSON, ArchiPy: TOML), environment, `.env`, values set in code, defaults
- [x] **CFG-5 P1** An environment variable that is set but empty counts as unset
- [x] **CFG-6 P1** `APP_NAME`, `ENVIRONMENT` and `LANGUAGE` at the top level instead of an `APP` section; `customize()` copies `APP_NAME` to the OTel service name, project name, JWT issuer and Temporal identity
- [x] **CFG-7 P1** ArchiPy's field names everywhere, so one `.env` serves a Python and a Node service: `AUTH.JWT`, `AUTH.TOTP`, `AUTH.PASSWORD_POLICY`, `AUTH.RATE_LIMITS`, `REDIS.MASTER_HOST`, `REDIS.TLS`, `REDIS.SENTINEL`, `REDIS.CLUSTER`, `REDIS.RETRY`, `KEYCLOAK.ADMIN`, `KEYCLOAK.TLS`, `KEYCLOAK.TOKEN_VALIDATION`, `POSTGRES.POOL`, `POSTGRES.COUNT_CACHE`, `OTEL.PUSHGATEWAY`
- [x] **CFG-8 P2** `POSTGRES.POSTGRES_DSN` fills host, port, user, password, database and the TLS options
- [x] **CFG-9 P2** Pool settings `SIZE` 20, `MAX_OVERFLOW` 1, `TIMEOUT` 30 s, `RECYCLE_SECONDS` 600
- [x] **CFG-10 P2** OTel: headers and TLS files per signal, batch sizes and delays, attribute, event and link limits, the metric cardinality limit; an error when it is enabled with every signal off; strictly increasing buckets
- [x] **CFG-11 P2** HTTP: `API_PREFIX`, `OPENAPI_URL`, `DOCS_URL`, `SWAGGER_UI_PARAMS`, `ACCESS_LOG`, `DATE_HEADER`, `LIMITS`
- [x] **CFG-12 P2** Kafka, ScyllaDB, Temporal and Keycloak fields that the Node clients support, and ArchiPy's lower bounds for the Kafka numbers

### Core
- [x] **CORE-1 P1** Passwords hashed by ArchiPy (PBKDF2-SHA256, also the old format) verify in ArchiNest, and the other way round (`password_utils.py`)
- [x] **CORE-2 P1** `TtlCache` never returns the result of another call for class instances, sets of objects, `NaN` and `null` (`ttl_caching.py`)
- [x] **CORE-3 P1** OpenAPI and Swagger UI with the common error responses, switched on by `DOCS_URL` and `OPENAPI_URL` (`app_utils.py`)
- [x] **CORE-4 P2** TOTP accepts a UUID or free text as secret, reports its expiry and rejects empty input (`totp_utils.py`)
- [x] **CORE-5 P2** JWT with RS, PS and ES algorithms (`jwt_utils.py`)
- [x] **CORE-6 P2** Password policy: `SPECIAL_CHARACTERS`, Unicode letters and digits, the policy checked before the history
- [x] **CORE-7 P2** `SearchOutputDto.totalCountEstimated` follows the configured threshold (`search_output_dto.py`)
- [x] **CORE-8 P2** `FilterOperationType` accepts ArchiPy's values such as `IN_LIST` (`base_types.py`)
- [x] **CORE-9 P2** `BaseDto` trims strings and ignores unknown keys (`base_dtos.py`)
- [x] **CORE-10 P2** More date format directives, and an error for an unknown one (`datetime_utils.py`)
- [x] **CORE-11 P2** Helpers read the global configuration: file links, holiday lookup, JWT, TOTP, passwords
- [x] **CORE-12 P2** `retry`, `timeout`, `timing` and `ttlCache` for plain functions, next to the decorators
- [x] **CORE-13 P3** Error messages name the offending value as ArchiPy's do

### SQL
- [x] **SQL-1 P1** A nested transactional call that fails rolls everything back, even when the outer method catches the error; a savepoint limits it to the nested call (`atomic.py`)
- [x] **SQL-2 P1** A filter whose value is `null` is skipped, except for `IS_NULL` and `IS_NOT_NULL` (`mixins.py`)
- [x] **SQL-3 P1** `CONTAINS` is case-sensitive; only `ILIKE` ignores case
- [x] **SQL-4 P1** Without a sort, results come newest first (`created_at` descending)
- [x] **SQL-5 P1** PostgreSQL transactions run at `REPEATABLE READ` by default, set by `ISOLATION_LEVEL`
- [x] **SQL-6 P1** The transaction decorator is named after the database it opens a transaction on, as ArchiPy's are, with a `savepoint` option
- [x] **SQL-7 P2** Concurrent SQLite transactions do not mix
- [x] **SQL-8 P2** Error classification: busy and locked SQLite, exhausted resources, unknown commit outcome, SQLSTATE classes 22 and 23, pool timeouts, transaction errors, and a fallback on the message (`driver_errors.py`)
- [x] **SQL-9 P2** Driver errors are logged where they are mapped
- [x] **SQL-10 P2** `COUNT_THRESHOLD` and the count cache apply to Prisma searches by default
- [x] **SQL-11 P3** Totals of grouped searches, sorting by a joined column, an error for an unknown sort order, numbers and dates in `LIKE` filters
- [x] **SQL-12 P3** `forTesting(name)` for named databases. With Prisma, `forRoot({ client, name })` takes the test client

### Observability
- [x] **OBS-1 P1** Decorators named as in ArchiPy: `TraceSpan`, `TraceRoot`, `TraceClass`, `MeasureDuration`, `CountCalls`
- [x] **OBS-2 P1** Captured arguments: `session`, `csrf` and camelCase keys are redacted, also inside class instances
- [x] **OBS-3 P2** `traceSpan`, `measureDuration` and `countCalls` for plain functions; `unit`, a `cancelled` status, `exclude` for classes, static methods, the configured buckets
- [x] **OBS-4 P2** A telemetry start that fails is logged and does not stop the application
- [x] **OBS-5 P2** Process and host metrics (`SYSTEM_METRICS_ENABLED`)

### Temporal
- [x] **TMP-1 P1** Decorators for workflows and activities. ArchiPy uses the ones of the Python SDK; the TypeScript SDK has none
- [x] **TMP-2 P2** The `ACTIVITY`, `RETRY` and `WORKFLOW` settings reach workers that use a prebuilt bundle
- [x] **TMP-3 P3** `TransactionalActivity` (ArchiPy: `AtomicActivity`) can choose the database by name (`with_db_type`)
- [x] **TMP-4 P3** The worker connection uses the same connection settings as the client

### Redis
- [x] **RED-1 P2** Unix socket connections, keepalive, health check, `RETRY.ATTEMPTS` 0 and `RETRY.ON_TIMEOUT`, warnings for credentials without TLS
- [x] **RED-2 P2** `ZUNION`/`ZINTER` with `COUNT`, `ZADD INCR`, `SET GET`
- [x] **RED-3 P2** Newer commands: set members with an expiry, `SDIFFCARD`, `SUNIONCARD`, `ZMOVE`, `BZMOVE`, `ZMOVEMEMBER`, `LMOVEM`, `BLMOVEM`, `BITRANGEINTARRAY`, `BLESS`, client list iteration, count-min sketch
- [x] **RED-4 P2** Pipelines with every command, and `WATCH`
- [x] **RED-5 P3** Search: raw results, extra options, durations, `FT.HYBRID` with grouping and a cursor
- [x] **RED-6 P3** Binary values
- [x] **RED-7 P3** Routing metadata for custom cluster commands. When slots move, `ioredis` follows the `MOVED` answer and refreshes its slot map; it has no support for the maintenance notifications that ArchiPy listens to

### Kafka
- [x] **KAF-1 P1** The transaction timeout reaches the broker
- [x] **KAF-2 P1** `commitTransaction` refuses to commit after a failed send
- [x] **KAF-3 P1** Keyed messages go to the partition an ArchiPy producer picks (CRC32)
- [x] **KAF-4 P1** A rebalance drops the messages and offsets of partitions that were taken away
- [x] **KAF-5 P2** `assign` from an offset, out-of-range offsets, `MAX_POLL_INTERVAL_MS`
- [x] **KAF-6 P3** Topic subscriptions by pattern (`^orders-.*`)

### Other adapters
- [x] **SCY-1 P2** ScyllaDB retries: connection errors, batches, and only the timeouts that are safe to retry
- [x] **ELA-1 P2** Elasticsearch `bulk` with chunk sizes, `raiseOnError`, streaming and the metadata keys of the Python helper; `scan` fails when shards fail
- [x] **ELA-2 P3** `TLS.VERSION` is a minimum; a custom TLS context
- [x] **MIN-1 P2** MinIO: proxy, CA and region settings of the environment, addressing style `auto`, half a credential pair rejected
- [x] **VLT-1 P2** Vault: redirects of a standby node, proxy and CA settings of the environment, `vault_role` in the not-found error of dynamic credentials
- [x] **KEY-1 P1** A guarded HTTP request asks Keycloak for the user, so a logged-out token is refused
- [x] **KEY-2 P1** Keycloak secrets do not show up when the configuration is printed
- [x] **KEY-3 P2** `getAuthenticatedOwner()`, `getAuthenticatedActor()` and the authentication context without a decorator
- [x] **KEY-4 P2** Error classes for an existing user, client, role or realm, for the password policy, and the rest of ArchiPy's list
- [x] **KEY-5 P2** Clients: ArchiPy's defaults and another realm. Groups: attributes, `skipExists`, the full hierarchy, search within a user's groups. Composite roles by name
- [x] **KEY-6 P2** Proxies, extra headers, pool size, the switch for admin calls, one file for certificate and key, `clearAllCaches()`, a subject that is not a UUID
- [x] **GRP-1 P1** Errors use the configured language
- [x] **GRP-2 P1** Protobuf DTOs map `Timestamp`, `Duration`, wrappers, `Struct` and `FieldMask`, and refuse unknown fields. `Any` stays an unmapped message, because it needs a registry of types
- [x] **GRP-3 P2** Client interceptors may be async and see the request, the response and errors
- [x] **GRP-4 P3** `MAX_CONCURRENT_RPCS`; the rate limiter uses the configured Redis; error data on `UNAVAILABLE`
- [x] **PAY-1 P3** Parsian takes the service address from the WSDL; both gateways accept SOCKS and environment proxies; Saman accepts numbers sent as text
- [x] **EML-1 P3** Email attachments from a stream

### Documentation
- [x] **DOC-1** The layers page follows ArchiPy's
- [x] **DOC-2** Why ArchiNest
- [x] **DOC-3** Advice against gRPC server reflection

### Cannot be done in Node
The reason is the client library or the language:

- gRPC response compression and the HTTP/2 ping limits: `@grpc/grpc-js` has neither on the server.
- Thread pools and worker counts: Node runs one event loop per process.
- Cancelling a running method: `Timeout` stops waiting, but a promise cannot be cancelled from outside.
- ScyllaDB frame compression, shard awareness and protocol version 5: `cassandra-driver` has none of them.
- Kafka cooperative rebalancing and statistics: they belong to librdkafka.
- Redis maintenance notifications: `ioredis` does not implement them.
- Redis `MAX_CONNECTIONS` and `REQUIRE_FULL_COVERAGE`: `ioredis` uses one connection per node.
- `READ_TIMEOUT` and `WRITE_TIMEOUT` of MySQL, pre-ping, LIFO and reset on return of the pools: the drivers have no such settings.
- Pydantic, SQLAlchemy and Pydantic AI settings.
- Microseconds: a JavaScript `Date` has milliseconds.

## First comparison, by feature

### Core (`@archinest/core`)

#### Helpers: decorators (`archipy/helpers/decorators`) [decorators.feature]
- [x] **P1** `retry` with a retry policy: attempts, exponential backoff, jitter, retry-on and ignored error types; `ResourceExhaustedError` when the attempts run out (`retry_policy.py`) [retry_decorator_steps]
- [x] **P1** `timeout` for async methods, raising a deadline error (`timeout_limit.py`) [timeout_decorator_steps]
- [x] **P2** `timing` log decorator (`timing_log.py`) [timing_decorator_steps]
- [x] **P2** Deprecation decorators: method/class deprecation warning and deprecation error (`deprecation_warnings.py`, `deprecation_exception.py`) [deprecation_decorators_steps]
- [x] **P3** `singleton` class decorator and singleton metaclass equivalent (`singleton_class.py`, `helpers/metaclasses/singleton.py`) [singleton_metaclass.feature]. It is a plain `Singleton()` class decorator; Nest providers are singletons already.

#### Helpers: utils (`archipy/helpers/utils`)
- [x] **P1** `DatetimeUtils`: now/UTC now/epoch, string ↔ date conversions, before/after helpers, `ensureTimezoneAware`, date ranges, Jalali conversion and holiday check (`datetime_utils.py`) [datetime_utils.feature]
- [x] **P1** `StringUtils`: Persian/Arabic text and digit normalisation, English ↔ Persian digits, punctuation and spacing cleanup, masking of emails/phones/URLs, camel ↔ snake case, 3-digit delimiter (`string_utils.py`, `string_utils_constants.py`) [string_utils.feature]
- [x] **P2** `BaseUtils`: Iranian mobile/landline sanitising and validation, national code validation (`base_utils.py`) [base_utils.feature]
- [x] **P2** `FileUtils`: secure (signed, expiring) links and file name validation (`file_utils.py`) [file_utils.feature]
- [x] **P2** `AppUtils` for Nest: `AppUtils.createHttpApp` with CORS, gzip, trusted host, HTTPS redirect, body size and form field limits and error filters; `AppUtils.uniqueRouteId`. OpenTelemetry is not started by the factory: an application imports `@archinest/observability/register` (`app_utils.py`, `_app_fastapi.py`) [app_utils.feature]
- [x] **P2** Server-sent events behind the same CORS, trusted-host and gzip middleware, with an error after the stream has started sent as an error event (`fastapi_sse_steps`) [app_utils.feature]
- [x] **P3** `RateLimitUtils`: window computation shared by HTTP and gRPC limiters (`rate_limit_utils.py`)

#### Helpers: errors (`archipy/helpers/errors`) [error_handling.feature]
- [x] **P1** `captureException` helper that records an error on the active span and the logger (`capture.py`)
- [x] **P1** `resolveError`: an ArchiNest error passes through, a validation error becomes INVALID_ARGUMENT or INTERNAL, anything else becomes a generic INTERNAL error. ArchiPy has no table of third-party errors here (`mapping.py`)
- [x] **P1** Validation error formatting: `formatValidationErrors`, `requestValidationError`, the INVALID_ARGUMENT vs INTERNAL rule, never echoing the rejected input (`validation.py`)
- [x] **P2** OpenAPI error response schemas per error type, `getNestExceptionResponses` (`fastapi/openapi.py`, `fastapi/response_dtos.py`)
- [x] **P2** Error message localisation (FA/EN) driven by `LanguageType` (`models/types/language_type.py`)

#### Models
- [x] **P1** Range DTOs: integer, decimal, date, datetime and datetime-interval ranges with order checks (`models/dtos/range_dtos.py`) [range_dtos.feature]
- [x] **P1** Search output DTOs: `SearchOutputDto` with results + total, `ExactSearchOutputDto` (`search_output_dto.py`)
- [x] **P2** `ArchivableEntity` and `ArchivableDeletableEntity`, in core, as TypeORM base classes and as Prisma schema fragments (`models/entities/sqlalchemy/base_entities.py`)
- [x] **P2** Admin and manager columns for Prisma (schema fragments) and their attribute interfaces in core
- [x] **P2** TypeORM base classes with admin and manager columns, one for each ArchiPy combination
- [x] **P2** Types: `ActorType`, `OwnerType`, `LanguageType`, `PersianDigitType`, `TimeIntervalUnitType` (`models/types`)
- [x] **P3** Email DTOs and types (`email_dtos.py`, `email_types.py`)
- [x] **P3** `TemporalError` family (`models/errors/temporal_errors.py`)

#### Configs (`archipy/configs`) [base_config.feature]
- [x] **P2** `EnvironmentType` with the local/dev/test/production helpers and the log level derived from them; ArchiPy applies no other production checks (`environment_type.py`)
- [x] **P2** Config template / example generator (`config_template.py`)
- [x] **P3** Vault settings source: load secrets from Vault into config sections (`vault_settings_source.py`)
- [x] **P3** Sections `ELASTIC`, `EMAIL`, `GRPC`, `GRPC_RATE_LIMIT`, `KAFKA`, `MINIO`, `PARSIAN_SHAPARAK`, `SAMAN_SHAPARAK`, `VAULT`, the SQL sections and `HTTP` for the Nest server
- [x] **P3** `SCYLLADB` and `TEMPORAL` sections
- [x] **P3** `PAGINATION` section: `MAX_ITEMS` limits `PaginationDto` and the search adapters
- [x] **P3** `COUNT_THRESHOLD` of the SQL sections is filled from `PAGINATION__MAX_ITEMS` when it is unset (`base_config.py`)

### SQL (`@archinest/postgres-prisma`, `@archinest/postgres-typeorm`, `sqlite`, `mysql`, `starrocks`)
- [x] **P1** Several databases in one app: named Nest providers, and `@Transactional('reports')` choosing the database (`session_manager_registry.py`) [sqlalchemy_multiple_databases.feature]
- [x] **P1** Statement, lock and connect timeouts and TLS settings (sslmode, CA, client cert) in `PostgresConfigSection`, for Prisma and TypeORM (`sqlalchemy_timeout_steps`, `sqlalchemy_tls_steps`)
- [x] **P2** `execute` / `scalars` raw-query helpers on the TypeORM adapter port (`adapters/base/sqlalchemy/ports.py`)
- [x] **P2** `execute` / `scalars` on the Prisma `PostgresAdapter`, with bound parameters
- [x] **P2** Query explain helper and count-request optimisation used by search (`mixins.py` `_ExplainJson`, `query_helpers.py`)
- [x] **P2** Database spans for PostgreSQL, MySQL and StarRocks. They come from the instrumentations of the drivers and ORMs (`pg`, `mysql2`, TypeORM, Prisma), not from a span written per adapter call (`atomic_transactions_apm_*`, `adapter_spans_steps`)
- [x] **P3** SQLite spans, from the TypeORM instrumentation
- [x] **P3** SQLite adapter (in-process tests), MySQL adapter, StarRocks adapter (`packages/sqlite|mysql|starrocks`) [atomic_transactions_sqlite|mysql|starrocks.feature]

### Redis (`@archinest/redis`) [redis_adapter.feature]
- [x] **P1** Streams: XADD/XREAD/XRANGE/XTRIM, consumer groups, pending entries, claim (`adapter_mixins/streams.py`)
- [x] **P2** RediSearch: index schema DTOs, create/alter/drop index, upsert documents, text/KNN/vector-range/hybrid search, aggregate, aliases, query escaping (`search.py`, `models/dtos/redis/search/*`, `models/types/redis_search_types.py`)
- [x] **P2** Spans for Redis commands and search, from the `ioredis` instrumentation (`redis_adapter_apm.feature`)
- [x] **P3** `FT.HYBRID` with a cursor
- [x] **P3** Custom command metadata for cluster routing (`redis_capability_steps`)
- [x] **P2** Client-side caching (tracking modes and invalidation) (`redis_capability_steps`)
- [x] **P3** Array commands (`adapter_mixins/arrays.py`)
- [x] **P3** Async scan iterators for keys/sets/hashes/sorted sets (`async_iteration.py`)
- [x] **P3** Sharded pub/sub (SPUBLISH/SSUBSCRIBE), a minimum interval between slot map refreshes, node backup commands (`redis_capability_steps`)
- [x] **P3** Slot refresh after a slot has moved, on the `MOVED` answer instead of the notification (`redis_capability_steps`)

### Keycloak (`@archinest/keycloak`)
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

### Observability (`@archinest/observability`) [otel.feature, otel_configuration.feature]
- [x] **P1** Adapter spans for SQL, Redis and Keycloak. Their names and attributes are those of the libraries' instrumentations (`adapter_spans_steps`)
- [x] **P2** Metrics push to a Pushgateway (`_otel/metrics_export.py`)
- [x] **P3** Logs path: records of the structured logger reach the OTLP exporter with trace ids [otel.feature] (`_otel/logging_handler.py`)
- [x] **P3** Elastic APM compatibility mode (`elastic_apm_telemetry.feature`)
- [ ] **P3** LLM/agent instrumentation (ArchiPy instruments Pydantic AI). There is no Node counterpart without choosing an agent framework (`pydantic_ai_otel.feature`)

### gRPC (`@archinest/grpc`)
- [x] **P2** Server and client interceptors base (`helpers/interceptors/grpc/base`) [grpc_helpers.feature]
- [x] **P2** Error mapping and abort with trailing metadata (`helpers/errors/grpc`) [error_handling.feature gRPC scenarios]
- [x] **P2** OpenTelemetry metrics interceptor (`interceptors/grpc/otel_metrics`)
- [x] **P2** Rate limit guard with identifiers and stores (`interceptors/grpc/rate_limit`) [grpc_rate_limit.feature]
- [x] **P2** Keycloak auth for gRPC (`keycloak_auth_guards_grpc.feature`)
- [x] **P2** gRPC server and client spans with trace context in metadata, through `@opentelemetry/instrumentation-grpc` [otel.feature and otel_configuration.feature gRPC scenarios]
- [x] **P3** Protobuf DTO base (`models/dtos/base_protobuf_dto.py`), TLS, client compression and streaming helpers [grpc_helpers.feature]
- [ ] **P3** Server response compression: `grpc-js` does not compress responses

### New adapter packages (ArchiPy `packages/*`)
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

### Behaviour inside ported areas
- [x] **P2** JWT: `aud`, `jti` and token version claims, clock skew leeway, required and protected claims, the HS256, HS384 and HS512 algorithms (`jwt_utils.py`) [jwt_utils.feature]
- [x] **P3** TOTP replay guard (`verifyTotpOnce`) and secrets derived from a master key (`totp_utils.py`) [totp_utils.feature]
- [x] **P3** A retryable flag on errors, set on deadlock, serialization and resource exhaustion [database_error_classification.feature]

### Not applicable to ArchiNest
These ArchiPy pieces have no TypeScript counterpart worth building:
- Sync vs async adapter pairs (ArchiNest is async-only).
- Pydantic, SQLAlchemy and redis-py specifics (model validators, ORM session internals, RESP2 negotiation of redis-py).
- Uvicorn runner settings (replaced by the Nest HTTP server settings above).
- Python runtime details checked by `optional_dependencies.feature` (import guards); ArchiNest uses optional peer dependencies instead and already has its own `optional_dependencies.feature`.
