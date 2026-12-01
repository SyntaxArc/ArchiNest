Feature: Observability building blocks
  As a developer
  I want JSON logs, redaction, request context, health checks, tracing and metrics that work without a collector
  So that the observability package can be verified in memory

  Mirrors the in-memory parts of ArchiPy otel.feature and otel_configuration.feature where ArchiNest has the same capability. The logging, redaction, request context and health scenarios are specific to ArchiNest. Nothing here needs Docker.

  Scenario: The logger writes one JSON line per call
    Given a structured logger with base fields service "orders" and version "1.4.0"
    When I log "order created" with the log method
    Then the last log line should have field "message" equal to "order created"
    And the last log line should have field "level" equal to "info"
    And the last log line should have field "service" equal to "orders"
    And the last log line should have field "version" equal to "1.4.0"
    And the last log line should have a field "time" that matches "^\d{4}-\d{2}-\d{2}T"

  Scenario: The Nest context argument is recorded as a field
    Given a structured logger writing JSON
    When I log "order created" with context "OrdersController"
    Then the last log line should have field "context" equal to "OrdersController"
    And the last log line should have field "message" equal to "order created"

  Scenario: An object message supplies the message and the attributes
    Given a structured logger writing JSON
    When I log the object message "order paid" with attribute "amount" set to 120
    Then the last log line should have field "message" equal to "order paid"
    And the last log line should have field "amount" equal to the number 120

  Scenario: Extra non-string arguments are appended to the message
    Given a structured logger writing JSON
    When I log "retries left" followed by the number 3
    Then the last log line should have field "message" equal to "retries left 3"

  Scenario Outline: A logger at level <threshold> writes <lines> lines for a <method> call
    Given a structured logger with level <threshold>
    When I log "probe" with the <method> method
    Then the number of written log lines should be <lines>

    Examples:
      | threshold | method  | lines |
      | info      | debug   | 0     |
      | info      | log     | 1     |
      | info      | warn    | 1     |
      | warn      | log     | 0     |
      | warn      | error   | 1     |
      | debug     | debug   | 1     |
      | trace     | verbose | 1     |
      | error     | warn    | 0     |
      | error     | fatal   | 1     |

  Scenario: The enabled levels can be replaced at runtime
    Given a structured logger writing JSON
    When I replace the enabled log levels with "error,fatal"
    Then the log level error should be enabled
    And the log level log should be disabled
    When I log "ignored" with the log method
    Then the number of written log lines should be 0

  Scenario: An error is serialized with its type and message
    Given a structured logger writing JSON
    When I log an error "payment failed" carrying a TypeError "bad card"
    Then the last log line should have field "level" equal to "error"
    And the last log line should have field "err.type" equal to "TypeError"
    And the last log line should have field "err.message" equal to "bad card"
    And the last log line should have a field "err.stack" that matches "TypeError"

  Scenario: A Nest error call with a stack text and a context keeps both
    Given a structured logger writing JSON
    When I log the failure "payment failed" with the stack text "trace line" and context "PaymentsLogic"
    Then the last log line should have field "context" equal to "PaymentsLogic"
    And the last log line should have field "stack" equal to "trace line"

  Scenario: Sensitive attributes are redacted by default
    Given a structured logger writing JSON
    When I log "login" with attribute "password" set to "hunter2"
    Then the last log line should have field "password" equal to "***"

  Scenario: Nested headers are redacted
    Given a structured logger writing JSON
    When I log "request" with a nested header "authorization" set to "Bearer abc"
    Then the last log line should have field "request.headers.authorization" equal to "***"
    And the last log line should have field "request.headers.accept" equal to "json"

  Scenario: Custom redaction fields and censor are honoured
    Given a structured logger redacting fields "ssn" with censor "[hidden]"
    When I log "profile" with attribute "ssn" set to "123"
    Then the last log line should have field "ssn" equal to "[hidden]"

  Scenario: A child logger adds redacted bindings to every line
    Given a structured logger writing JSON
    When I create a child logger with binding "token" set to "t-1"
    And I log "child line" with the log method
    Then the last log line should have field "token" equal to "***"

  Scenario: Request context fields appear in the log line
    Given a request context service
    And a structured logger writing JSON
    When I log "in request" inside a request context with id "req-42" and actor "user-9"
    Then the last log line should have field "request_id" equal to "req-42"
    And the last log line should have field "actor_id" equal to "user-9"
    And the last log line should have field "actor_type" equal to "user"
    And the last log line should have field "tenant" equal to "acme"

  Scenario: The active span ids appear in the log line
    Given OpenTelemetry records in memory
    And a structured logger writing JSON
    When I log "traced line" while the span "log_span" is active
    Then the last log line should carry the trace and span ids of the active span

  Scenario: OpenTelemetry log emission follows its own threshold
    Given a structured logger exporting to OpenTelemetry from level warn
    When I log "quiet" with the log method
    And I log "loud" with the error method
    Then the OpenTelemetry log records should be "loud"
    And the OpenTelemetry log record "loud" should have severity "ERROR"
    And the number of written log lines should be 2

  Scenario: OpenTelemetry log records carry redacted attributes and exception details
    Given a structured logger that also exports to OpenTelemetry
    When I log "otel redacted" with attribute "token" set to "abc"
    And I log an error "otel failed" carrying a TypeError "bad input"
    Then the OpenTelemetry log record "otel redacted" should have attribute "token" equal to "***"
    And the OpenTelemetry log record "otel failed" should have attribute "exception.type" equal to "TypeError"
    And the OpenTelemetry log record "otel failed" should have attribute "exception.message" equal to "bad input"
    And the OpenTelemetry log record "otel failed" should have an exception stack trace

  Scenario: Nested objects and arrays are redacted by key
    When I redact the following JSON document
      """
      {"user": {"name": "ada", "Password": "p1"}, "items": [{"apiKey": "k"}, {"title": "ok"}], "userToken": "t"}
      """
    Then the redacted document should equal
      """
      {"user": {"name": "ada", "Password": "***"}, "items": [{"apiKey": "***"}, {"title": "ok"}], "userToken": "***"}
      """

  Scenario: A circular reference is replaced by a marker
    When I redact an object that references itself
    Then the redacted value should mark the cycle as "[Circular]"

  Scenario: A deep structure is truncated at the maximum depth
    When I redact a structure nested 6 levels deep with a maximum depth of 3
    Then the redacted value should contain "[Truncated]" where the depth ran out

  Scenario: An Error is copied with its cause and a censored property
    When I redact an Error with cause "inner" and a token property "abc"
    Then the redacted error should keep its type, message and cause and censor the token

  Scenario: Dates and class instances are left alone
    When I redact an object holding a Date and a class instance
    Then the Date and the class instance should be returned unchanged

  Scenario: Headers are redacted by name
    When I redact the headers authorization "Bearer abc", cookie "sid=1" and accept "json"
    Then the redacted headers should be authorization "***", cookie "***" and accept "json"

  Scenario Outline: URLs have sensitive query parameters censored
    When I redact the URL "<url>"
    Then the redacted URL should be "<redacted>"

    Examples:
      | url                                | redacted                           |
      | /callback                          | /callback                          |
      | /callback?page=2                   | /callback?page=2                   |
      | /callback?token=abc&page=2         | /callback?token=***&page=2         |
      | /callback?api%5Fkey=abc&flag       | /callback?api%5Fkey=***&flag       |
      | /callback?PASSWORD=x&secret=y      | /callback?PASSWORD=***&secret=***  |
      | /callback?bad%E0%A4%A=x&token=y    | /callback?bad%E0%A4%A=x&token=***  |

  Scenario: URL redaction accepts custom fields and censor
    When I redact the URL "/export?ssn=123&page=1" with the fields "ssn" and censor "[hidden]"
    Then the redacted URL should be "/export?ssn=[hidden]&page=1"

  Scenario Outline: Key sensitivity is a case-insensitive substring match
    When I check whether the key "<key>" is sensitive
    Then the key sensitivity should be <sensitive>

    Examples:
      | key           | sensitive |
      | password      | true      |
      | Authorization | true      |
      | userToken     | true      |
      | x-api-key     | false     |
      | name          | false     |

  Scenario Outline: A request id header value of <header> is turned into <picked>
    When I pick a request id from the header value "<header>"
    Then the picked request id should be "<picked>"

    Examples:
      | header           | picked           |
      | req-1            | req-1            |
      | trace:abc.def_9  | trace:abc.def_9  |

  Scenario Outline: An unusable request id header value is replaced
    When I pick a request id from the header value "<header>"
    Then the picked request id should be a generated UUID

    Examples:
      | header                  |
      | has spaces              |
      | semi;colon              |
      | <script>                |
      | 0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789 |

  Scenario: The first value of a repeated request id header is used
    When I pick a request id from the header list "first-id,second-id"
    Then the picked request id should be "first-id"

  Scenario: A missing request id header produces a generated id
    When I pick a request id from a missing header
    Then the picked request id should be a generated UUID
    And the default request id header should be "x-request-id"

  Scenario: The request context is empty outside a run
    Given a request context service
    Then the request context should be inactive with no request id, actor or snapshot

  Scenario: Writing to the request context outside a run is refused
    Given a request context service
    When I set an actor outside a request context
    Then the operation should fail with Error
    And the context error should mention "active request context"

  Scenario: Writing an attribute outside a run is refused
    Given a request context service
    When I set an attribute outside a request context
    Then the context error should mention "setAttribute"

  Scenario: A run seeds the request id and actor and nested runs reuse them
    Given a request context service
    When I run inside a request context seeded with id "req-7" and actor "svc-1"
    Then the request context snapshot should hold request id "req-7", actor id "svc-1", actor type "service" and tenant "acme"
    And a nested run should keep the outer request id "req-7"

  Scenario: All healthy indicators produce an up report
    Given a readiness indicator "database" that is up
    And a readiness indicator "cache" that is void
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the health status should be up
    And the check "database" should be up
    And the check "cache" should be up
    And the check "database" should have a latency and the detail "answered" equal to 1

  Scenario: One failing indicator makes the report down
    Given a readiness indicator "database" that is up
    And a readiness indicator "cache" that is false
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the health status should be down
    And the check "database" should be up
    And the check "cache" should be down

  Scenario: A result object with status down is honoured
    Given a readiness indicator "queue" that is down
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "queue" should be down

  Scenario: A throwing indicator hides its message by default
    Given a readiness indicator "database" that is throwing
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "database" should be down
    And the check "database" should report the error "TypeError"

  Scenario: A throwing indicator exposes its message when asked to
    Given a readiness indicator "database" that is throwing
    When I run the readiness checks with a timeout of 1000 ms and exposed errors true
    Then the check "database" should report the error "connection refused"

  Scenario: A slow indicator is cut off by the timeout
    Given a readiness indicator "slow-dependency" that is slow
    When I run the readiness checks with a timeout of 50 ms and exposed errors true
    Then the check "slow-dependency" should be down
    And the check "slow-dependency" should report the error "health indicator slow-dependency exceeded 50ms"

  Scenario: Liveness and readiness are separate groups
    Given a liveness indicator "process" that is up
    And a readiness indicator "database" that is false
    When I run the liveness checks with a timeout of 1000 ms and exposed errors false
    Then the health status should be up
    And the check "process" should be up

  Scenario: The memory indicator compares heap usage with its limit
    Given a readiness memory indicator limited to 1 bytes
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "memory" should be down
    And the check "memory" should have memory details

  Scenario: The memory indicator is up under a generous limit
    Given a readiness memory indicator limited to 100000000000 bytes
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "memory" should be up

  Scenario: The TCP indicator is up for a listening port
    Given a readiness TCP indicator "broker" for a listening local port
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "broker" should be up
    And the check "broker" should have the detail "host" equal to "localhost"

  Scenario: The TCP indicator is down for a closed port
    Given a readiness TCP indicator "broker" for a closed local port
    When I run the readiness checks with a timeout of 1000 ms and exposed errors false
    Then the check "broker" should be down
    And the check "broker" should have a failure reason

  Scenario: The liveness endpoint answers 200
    Given a Nest application exposing health endpoints
    When I request the health path "/health/live"
    Then the health response status should be 200
    And the health response should list the check "process" as up

  Scenario: The readiness endpoint answers 503 when a check fails
    Given a Nest application exposing health endpoints
    When I request the health path "/health/ready"
    Then the health response status should be 503

  Scenario: The health paths are configurable
    Given a Nest application with the health path "status", liveness "alive" and readiness "ready-now"
    When I request the health path "/status/ready-now"
    Then the health response status should be 200

  Scenario: captureArgs accepts a positional index and labels it with the parameter name
    Given Traced in-memory function "indexed" capturing "userId" at index 0
    When I call the in-memory function with userId 9
    Then the in-memory span "indexed" should have attribute "code.function.arg.userId" equal to "9"

  Scenario: Long string arguments are captured whole
    Given Traced in-memory function "long_string" capturing the payload
    When I call the in-memory function with a payload of 2000 characters
    Then the in-memory span "long_string" attribute "code.function.arg.payload" should be 2000 characters long

  Scenario: Long serialized object arguments are truncated
    Given Traced in-memory function "long_object" capturing the payload
    When I call the in-memory function with an object payload holding 2000 characters
    Then the in-memory span "long_object" attribute "code.function.arg.payload" should be 1027 characters long
    And the in-memory span "long_object" should have attribute "code.function.arg.payload" ending with "..."

  Scenario: Object arguments are captured as JSON
    Given Traced in-memory function "object_arg" capturing the payload
    When I call the in-memory function with the object payload "id"
    Then the in-memory span "object_arg" should have attribute "code.function.arg.payload" equal to '{"id":1}'

  Scenario: An undefined argument is captured as text
    Given Traced in-memory function "undefined_arg" capturing the payload
    When I call the in-memory function with an undefined payload
    Then the in-memory span "undefined_arg" should have attribute "code.function.arg.payload" equal to "undefined"

  Scenario: Span kind and static attributes are applied
    Given Traced in-memory function "client_call" with kind CLIENT and static attribute "peer.service" set to "billing"
    When I call the in-memory function with userId 1
    Then the in-memory span "client_call" should have kind 2
    And the in-memory span "client_call" should have attribute "peer.service" equal to "billing"

  Scenario: An async rejection ends the span with the error
    Given an async function decorated with Traced that raises an error
    When I call the traced async function and it fails
    Then the operation should fail with RuntimeFailure
    And the in-memory span "Holder.work" should have status ERROR
    And the in-memory span "Holder.work" should have 1 exception event
    And the in-memory span "Holder.work" should have error type "RuntimeFailure"

  Scenario: TracedRoot starts a new trace that links to the caller
    Given an in-memory sync function decorated with TracedRoot named "fresh_root"
    When I call the in-memory function inside the ambient span "caller"
    Then the in-memory span "fresh_root" should link to the ambient span and start a new trace

  Scenario Outline: A <failure> failure is classified as <type> and recorded with status <status>
    When I record the failure "<failure>" on a span
    Then the failure should be classified as error type "<type>" and handled <handled>
    And the failure span should have status <status>

    Examples:
      | failure           | type            | handled | status |
      | NotFoundError     | NOT_FOUND       | true    | UNSET  |
      | InternalError     | INTERNAL_ERROR  | false   | ERROR  |
      | Error             | Error           | false   | ERROR  |
      | HttpException 404 | HttpException   | true    | UNSET  |
      | HttpException 502 | HttpException   | false   | ERROR  |
      | string            | string          | false   | ERROR  |

  Scenario: A counter sums its additions per attribute set
    Given in-memory metrics with the duration buckets "0.1,1"
    When I add 2 to the counter "bdd.orders" with attribute "kind" set to "web"
    And I add 3 to the counter "bdd.orders" with attribute "kind" set to "web"
    And I add 5 to the counter "bdd.orders" with attribute "kind" set to "api"
    Then the metric "bdd.orders" should have the value 5 for attribute "kind" equal to "web"
    And the metric "bdd.orders" should have the value 5 for attribute "kind" equal to "api"

  Scenario: An up-down counter tracks increments and decrements
    Given in-memory metrics with the duration buckets "0.1,1"
    When I increment the up-down counter "bdd.inflight" twice and decrement it once
    Then the metric "bdd.inflight" should sum to 1

  Scenario: A gauge keeps the last value
    Given in-memory metrics with the duration buckets "0.1,1"
    When I set the gauge "bdd.temperature" to 10 and then to 21
    Then the metric "bdd.temperature" should have the single value 21

  Scenario: Duration histograms use the configured buckets
    Given in-memory metrics with the duration buckets "0.1,1"
    When I record 0.4 in the histogram "bdd.latency" with unit "s"
    Then the histogram "bdd.latency" should use the bucket boundaries "0.1,1"

  Scenario: Explicit buckets override the configured ones
    Given in-memory metrics with the duration buckets "0.1,1"
    When I record 0.4 in the histogram "bdd.custom" with buckets "0.5,5,50"
    Then the histogram "bdd.custom" should use the bucket boundaries "0.5,5,50"

  Scenario: A histogram without the seconds unit keeps the SDK buckets
    Given in-memory metrics with the duration buckets "0.1,1"
    When I record 12 in the histogram "bdd.bytes" with unit "By"
    Then the histogram "bdd.bytes" should use the SDK default bucket boundaries

  Scenario: Empty configured buckets fall back to the SDK buckets
    Given in-memory metrics with the duration buckets ""
    When I record 0.4 in the histogram "bdd.fallback" with unit "s"
    Then the histogram "bdd.fallback" should use the SDK default bucket boundaries

  Scenario: A histogram timer records seconds with extra attributes
    Given in-memory metrics with the duration buckets "0.1,1"
    When I time the histogram "bdd.timer" with a stop that adds the attribute "outcome"
    Then the timer should have returned a non-negative number of seconds
    And the histogram "bdd.timer" should have a datapoint with "outcome" equal to "done"
    And the histogram "bdd.timer" should have a datapoint with "stage" equal to "run"

  Scenario: Measuring a job records ok and error statuses
    Given in-memory metrics with the duration buckets "0.1,1"
    When I measure a successful and a failing job with the histogram "bdd.job"
    Then the operation should fail with TypeError
    And the histogram "bdd.job" should have a datapoint with "status" equal to "ok"
    And the histogram "bdd.job" should have a datapoint with "status" equal to "error"
    And the histogram "bdd.job" should have a datapoint with "error.type" equal to "TypeError"

  Scenario: An observable gauge reports a plain number
    Given in-memory metrics with the duration buckets "0.1,1"
    When I observe the gauge "bdd.pool" as the number 4
    Then the metric "bdd.pool" should have the single value 4

  Scenario: An observable gauge reports several attribute sets
    Given in-memory metrics with the duration buckets "0.1,1"
    When I observe the gauge "bdd.queues" for the queues "a" and "b"
    Then the metric "bdd.queues" should have the value 1 for attribute "queue" equal to "a"
    And the metric "bdd.queues" should have the value 2 for attribute "queue" equal to "b"

  Scenario: Instruments are cached by name
    Given in-memory metrics with the duration buckets "0.1,1"
    When I create the counter "bdd.cached" twice
    Then both counter lookups should return the same instrument

  Scenario: CountCalls counts every call
    Given an in-memory function decorated with CountCalls named "bdd.calls" that returns
    When I call the in-memory instrumented function 3 times
    Then the metric "bdd.calls" should sum to 3
    And the metric "bdd.calls" should have a datapoint with "status" equal to "ok"

  Scenario: MeasureDuration records one observation per call with the failure type
    Given an in-memory function decorated with MeasureDuration named "bdd.measured" that fails
    When I call the in-memory instrumented function 2 times
    Then the histogram "bdd.measured" should hold 1 datapoint with count 2
    And the histogram "bdd.measured" should have a datapoint with "error.type" equal to "RuntimeFailure"

  Scenario: A client error is counted as ok and carries no error type
    Given an in-memory function decorated with CountCalls named "bdd.client" that misses
    When I call the in-memory instrumented function 1 time
    Then the metric "bdd.client" should have a datapoint with "status" equal to "ok"
    And the metric "bdd.client" should have no datapoint with the attribute "error.type"

  Scenario: Method metrics survive a provider restart
    Given an in-memory function decorated with MeasureDuration named "bdd.restart" that returns
    When I call the in-memory instrumented function 1 time
    And I restart in-memory telemetry
    And I call the in-memory instrumented function 1 time
    Then the histogram "bdd.restart" should hold 1 datapoint with count 1

  Scenario: Starting with in-memory exporters publishes a started handle
    When I start OpenTelemetry in memory
    Then the handle should be started with the service name "test-service"
    And starting OpenTelemetry a second time should return the same handle

  Scenario: A disabled configuration never starts the SDK
    When I start a disabled OpenTelemetry configuration
    Then the handle should report that it is not started
    And the disabled handle should flush and shut down without effect

  Scenario: Flushing and shutting down with nothing running is harmless
    When I flush and shut down OpenTelemetry while nothing is running
    Then the operation should succeed

  Scenario: The instrumentation report lists enabled and unavailable instrumentations
    When I start OpenTelemetry with instrumentations "http,nestjs,prisma" and no exporters
    Then the instrumentation report should list "prisma" as enabled or unavailable and "http" as enabled

  Scenario: No instrumentation is enabled for an empty list
    When I start OpenTelemetry with instrumentations "" and no exporters
    Then the instrumentation report should be empty

  Scenario Outline: The <signal> target resolves to <url> from <source>
    Given an OTLP configuration with protocol "<protocol>" and endpoint "<endpoint>"
    And the APM server "<apm>" with secret token "<secret>" and API key "<key>"
    And the Sentry DSN "<dsn>" and the traces endpoint "<override>"
    When I resolve the <signal> target
    Then the target should have url "<url>", source "<source>" and authorization "<authorization>"

    Examples:
      | signal  | protocol      | endpoint                 | apm                    | secret | key | dsn                                      | override                   | url                                                         | source          | authorization |
      | traces  | grpc          | http://otel:4317         |                        |        |     |                                          |                            | http://otel:4317                                            | otlp-endpoint   | none          |
      | traces  | http/protobuf | http://otel:4318/        |                        |        |     |                                          |                            | http://otel:4318/v1/traces                                  | otlp-endpoint   | none          |
      | metrics | http/json     | http://otel:4318         |                        |        |     |                                          |                            | http://otel:4318/v1/metrics                                 | otlp-endpoint   | none          |
      | logs    | http/protobuf | http://otel:4318         |                        |        |     |                                          |                            | http://otel:4318/v1/logs                                    | otlp-endpoint   | none          |
      | traces  | http/protobuf | http://otel:4318         |                        |        |     |                                          | http://edge:9/custom       | http://edge:9/custom                                        | signal-endpoint | none          |
      | traces  | http/protobuf | http://otel:4318         | http://apm:8200        | tok    |     |                                          |                            | http://apm:8200/v1/traces                                   | apm             | Bearer tok    |
      | traces  | http/protobuf | http://otel:4318         | http://apm:8200        |        | k1  |                                          |                            | http://apm:8200/v1/traces                                   | apm             | ApiKey k1     |
      | traces  | grpc          | http://otel:4317         | http://apm:8200        |        |     |                                          |                            | http://apm:8200                                             | apm             | none          |
      | traces  | grpc          | http://otel:4317         |                        |        |     | https://pub@sentry.example.com/42        |                            | https://sentry.example.com/api/42/integration/otlp/v1/traces | sentry          | sentry sentry_key=pub |
      | logs    | grpc          | http://otel:4317         |                        |        |     | https://pub@sentry.example.com/42        |                            | https://sentry.example.com/api/42/integration/otlp/v1/logs  | sentry          | sentry sentry_key=pub |
      | metrics | grpc          | http://otel:4317         |                        |        |     | https://pub@sentry.example.com/42        |                            | none                                                        | none            | none          |

  Scenario: Sentry targets always use HTTP protobuf
    Given an OTLP configuration with protocol "grpc" and endpoint "http://otel:4317"
    And the Sentry DSN "https://pub@sentry.example.com/42" and the traces endpoint ""
    When I resolve the traces target
    Then the target protocol should be "http/protobuf"

  Scenario: A Sentry DSN is split into its parts
    When I parse the Sentry DSN "https://pub@errors.example.com/team/7"
    Then the DSN parts should be key "pub", host "errors.example.com", project "7" and origin "https://errors.example.com/team"

  Scenario: Sentry OTLP URLs and auth headers follow the DSN
    Then the Sentry OTLP URL for "metrics" of "https://pub@errors.example.com/7" should be "https://errors.example.com/api/7/integration/otlp/v1/metrics" with the auth header "sentry sentry_key=pub"

  Scenario: A DSN without a key is rejected
    When I parse the Sentry DSN "https://errors.example.com/7"
    Then the operation should fail with TypeError

  Scenario Outline: The standard variable <name> sets <field>
    When I apply the standard environment variable "<name>" with the value "<value>"
    Then the section field "<field>" should be "<expected>"

    Examples:
      | name                              | value                | field                | expected             |
      | OTEL_SERVICE_NAME                 | checkout             | SERVICE_NAME         | checkout             |
      | OTEL_EXPORTER_OTLP_ENDPOINT       | http://otel:4318     | OTLP_ENDPOINT        | http://otel:4318     |
      | OTEL_EXPORTER_OTLP_TRACES_ENDPOINT | http://t:4318/x     | TRACES_ENDPOINT      | http://t:4318/x      |
      | OTEL_EXPORTER_OTLP_METRICS_ENDPOINT | http://m:4318/x    | METRICS_ENDPOINT     | http://m:4318/x      |
      | OTEL_EXPORTER_OTLP_LOGS_ENDPOINT  | http://l:4318/x      | LOGS_ENDPOINT        | http://l:4318/x      |
      | OTEL_EXPORTER_OTLP_PROTOCOL       | http/json            | PROTOCOL             | http/json            |
      | OTEL_EXPORTER_OTLP_PROTOCOL       | carrier-pigeon       | PROTOCOL             | grpc                 |
      | OTEL_EXPORTER_OTLP_HEADERS        | a=1,b=2              | OTLP_HEADERS         | a=1,b=2              |
      | OTEL_EXPORTER_OTLP_COMPRESSION    | gzip                 | OTLP_COMPRESSION     | gzip                 |
      | OTEL_EXPORTER_OTLP_TIMEOUT        | 2500                 | OTLP_TIMEOUT_MS      | 2500                 |
      | OTEL_EXPORTER_OTLP_TIMEOUT        | soon                 | OTLP_TIMEOUT_MS      | 10000                |
      | OTEL_TRACES_SAMPLER               | always_off           | TRACES_SAMPLER       | always_off           |
      | OTEL_TRACES_SAMPLER_ARG           | 0.5                  | TRACES_SAMPLE_RATIO  | 0.5                  |
      | OTEL_TRACES_SAMPLER_ARG           | 2                    | TRACES_SAMPLE_RATIO  | 0.1                  |
      | OTEL_PROPAGATORS                  | b3,baggage           | PROPAGATORS          | b3,baggage           |
      | OTEL_RESOURCE_ATTRIBUTES          | team=core,tier=1     | RESOURCE_ATTRIBUTES  | team=core,tier=1     |
      | OTEL_METRIC_EXPORT_INTERVAL       | 5000                 | METRIC_EXPORT_INTERVAL_MS | 5000            |
      | OTEL_SDK_DISABLED                 | true                 | IS_ENABLED           | false                |

  Scenario: A value that was set explicitly wins over the standard variable
    Given an OpenTelemetry section with SERVICE_NAME "explicit"
    When I apply the standard environment variable "OTEL_SERVICE_NAME" with the value "from-env"
    Then the section field "SERVICE_NAME" should be "explicit"

  Scenario: Prefixed variables are loaded into typed sections
    When I load the observability config from "OTEL__IS_ENABLED=true;OTEL__SERVICE_NAME=orders;OTEL__OTLP_HEADERS=a=1,b=2;OTEL__METRIC_EXPORT_INTERVAL_MS=2500;APP__NAME=shop"
    Then the loaded config field "OTEL.IS_ENABLED" should be "true"
    And the loaded config field "OTEL.SERVICE_NAME" should be "orders"
    And the loaded config field "OTEL.OTLP_HEADERS" should be "a=1,b=2"
    And the loaded config field "OTEL.METRIC_EXPORT_INTERVAL_MS" should be "2500"
    And the loaded config field "APP.NAME" should be "shop"

  Scenario: Standard variables fill unset fields when the opt-in flag is on
    When I load the observability config from "OTEL__USE_STANDARD_ENV=true;OTEL_SERVICE_NAME=std-service;OTEL_EXPORTER_OTLP_ENDPOINT=http://std:4317"
    Then the loaded config field "OTEL.SERVICE_NAME" should be "std-service"
    And the loaded config field "OTEL.OTLP_ENDPOINT" should be "http://std:4317"

  Scenario: Standard variables are ignored without the opt-in flag
    When I load the observability config from "OTEL_SERVICE_NAME=std-service"
    Then the loaded config field "OTEL.SERVICE_NAME" should be ""

  Scenario: The resource carries service identity and parsed resource attributes
    Given an OpenTelemetry section with SERVICE_VERSION "2.0.1"
    And an OpenTelemetry section with ENVIRONMENT "staging"
    And an OpenTelemetry section with SERVICE_INSTANCE_ID "node-1"
    When I build the resource for the service "inventory"
    Then the resource should include "service.name" equal to "inventory"
    And the resource should include "service.version" equal to "2.0.1"
    And the resource should include "deployment.environment.name" equal to "staging"
    And the resource should include "service.instance.id" equal to "node-1"

  Scenario: Resource attributes without an equals sign are ignored
    Given an OpenTelemetry section with RESOURCE_ATTRIBUTES "team=core,broken"
    When I build the resource for the service "inventory"
    Then the resource should include "team" equal to "core"
    And the resource should not include "broken"
    And the resource should not include "deployment.environment.name"

  Scenario: The service name falls back to the application section
    When I resolve the service with the application name "storefront"
    Then the resolved service should be "storefront", version "0.0.0" and environment "local"

  Scenario: The service name falls back to unknown_service without an application section
    When I resolve the service without an application section
    Then the resolved service should be "unknown_service", version "none" and environment "none"

  Scenario: A response carries a generated request id that logic, logs and the body share
    Given a Nest application with the observability module
    When I request the order path "/orders/7"
    Then the order response status should be 200
    And the response header "x-request-id" should be a generated UUID
    And the order body should expose the request id from the header "x-request-id"

  Scenario: A valid inbound request id is kept
    Given a Nest application with the observability module
    When I request the order path "/orders/7" with the header "x-request-id" set to "client-req-1"
    Then the response header "x-request-id" should be "client-req-1"
    And the log line "showing order" should carry request id "client-req-1", actor "user-9" and a redacted password

  Scenario: An invalid inbound request id is replaced
    Given a Nest application with the observability module
    When I request the order path "/orders/7" with the header "x-request-id" set to "bad id;drop"
    Then the response header "x-request-id" should be a generated UUID

  Scenario: The request id header name is configurable
    Given a Nest application with the observability module and the request id header "X-Correlation-Id"
    When I request the order path "/orders/7" with the header "x-correlation-id" set to "corr-5"
    Then the response header "x-correlation-id" should be "corr-5"

  Scenario: The tracing interceptor records a handler span with Nest attributes
    Given a Nest application with the observability module
    When I request the order path "/orders/7"
    Then the handler span "OrdersController.show" should carry the Nest attributes for "show"
    And the handler span "OrdersController.show" should have status UNSET

  Scenario: A client error answers 404 and leaves the handler span unset
    Given a Nest application with the observability module
    When I request the order path "/orders/404"
    Then the order response status should be 404
    And the error body should have code "NOT_FOUND"
    And the handler span "OrdersController.show" should have status UNSET

  Scenario: A server error answers 500 and marks the handler span as failed
    Given a Nest application with the observability module
    When I request the order path "/orders/500"
    Then the order response status should be 500
    And the handler span "OrdersController.show" should have status ERROR

  Scenario: Excluded URLs get no handler span and no HTTP metrics
    Given a Nest application with the observability module
    When I request the order path "/health"
    Then the order response status should be 200
    And no handler span "HealthLikeController.ok" should be recorded
    And no metric named "app.http.server.request.duration" should be recorded

  Scenario: HTTP server metrics record route, method and status
    Given a Nest application with the observability module
    When I request the order path "/orders/7"
    Then the HTTP duration metric "app.http.server.request.duration" should have a datapoint for route "/orders/:id" with status 200
    And the active request counter "app.http.server.active_requests" should be back at zero

  Scenario: Failing requests record the error type on the HTTP duration metric
    Given a Nest application with the observability module
    When I request the order path "/orders/500"
    Then the HTTP duration metric "app.http.server.request.duration" should have a datapoint with error type "INTERNAL_ERROR"

  Scenario: The HTTP metric prefix is configurable
    Given a Nest application with the observability module and the metrics prefix "shop.http"
    When I request the order path "/orders/7"
    Then the HTTP duration metric "shop.http.request.duration" should have a datapoint for route "/orders/:id" with status 200

  Scenario: The tracing interceptor can be switched off
    Given a Nest application with the observability module and the tracing interceptor disabled
    When I request the order path "/orders/7"
    Then no handler span "OrdersController.show" should be recorded

  Scenario: The HTTP metrics interceptor can be switched off
    Given a Nest application with the observability module and the HTTP metrics interceptor disabled
    When I request the order path "/orders/7"
    Then no metric named "app.http.server.request.duration" should be recorded

  Scenario: The module starts the SDK itself when it was not started first
    Given an enabled OpenTelemetry configuration whose SDK was not started
    When I create the observability module with startSdk true
    Then the module should have started the SDK on its own
    And the observability status should be started with service "unknown_service" and the indicator up
    When I close the observability module
    Then the SDK should not be running

  Scenario: The module leaves the SDK alone when startSdk is false
    Given an enabled OpenTelemetry configuration whose SDK was not started
    When I create the observability module with startSdk false
    Then the SDK should not be running
    And the observability status should be enabled but not started and the indicator down
    And flushing through the service should resolve

  Scenario: The module reuses an SDK that is already running
    When I create the observability module on top of running in-memory telemetry
    Then the observability status should be started with service "test-service" and the indicator up
