Feature: OpenTelemetry decorators
  As a developer
  I want tracing and metrics decorators backed by OpenTelemetry
  So that spans and instruments are recorded for observability

  Mirrors ArchiPy otel.feature. The mirrored scenarios come first; each is tagged @needs-otel-collector, starts the real SDK against the OpenTelemetry collector container and reads what the collector wrote through its file exporter. The ArchiNest-only scenarios after them (structured logger, redaction, request context, health indicators, span and metric helpers, SDK lifecycle, Nest module wiring and interceptors) run in memory and need no Docker. ArchiNest differences: decorators are TraceSpan, TraceRoot, TraceClass, MeasureDuration and CountCalls; error.type is the code of an ArchiNest error and the JavaScript error name of any other failure; trace context is a link on TraceRoot spans; static span attributes are redacted by key like captured arguments. ArchiPy scenarios for FastAPI, Temporal, threads and the Python import machinery have no ArchiNest counterpart and are not ported, and its gRPC scenarios are ported in part, as described below.
  Not applicable from ArchiPy otel.feature, by reason. gRPC: the active request, duration histogram and RPC span scenarios are the last scenarios of this file, with the span named grpc.<package.Service>/<Method> by the OpenTelemetry gRPC instrumentation; the RPC metric attributes are checked in grpc_helpers.feature; the interceptor list scenarios (2) do not apply because the instrumentation is enabled by name; the interceptor stack and streaming scenarios belong to grpc_helpers.feature and grpc_rate_limit.feature. Server-sent events over FastAPI (4) and FastAPI log records (3) and distributed FastAPI and gRPC traces (4): the Nest scenarios cover the HTTP server, the same routes run on real Express and Fastify applications in packages/observability/test/platforms.spec.ts, and gRPC traces are in otel_configuration.feature. Temporal replay-safe providers and plugins (9): Temporal tracing is in temporal_adapter_apm.feature. Python runtime machinery: the threading instrumentor, the logging handler instrumentation, post-fork state, a missing dependency being a no-op, the no-op meter, the init retry back-off (2), shut down provider tracking, the adopted global tracer (3), partial exporter failure, concurrent histogram creation and the instrumentor version range scenarios for httpx2, SQLAlchemy and the Redis search guard (6). The metric cardinality limit outline, the async cancellation scenarios (2) and the failing metric instrument scenario run in memory near the end of this file. capture_args masking the function's own argument error does not apply: a JavaScript call has no argument errors. The OTLP endpoints and resources are covered in otel_configuration.feature.

  @needs-otel-collector
  Scenario: TraceSpan creates a span with the expected name
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan named "load_user"
    When I call the traced sync function
    Then a span named "load_user" should be recorded

  @needs-otel-collector
  Scenario: TraceSpan creates a span for an async function
    Given OpenTelemetry is configured with the collector
    And an async function decorated with TraceSpan named "load_user_async"
    When I call the traced async function
    Then a span named "load_user_async" should be recorded

  @needs-otel-collector
  Scenario: captureArgs records named arguments as span attributes
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that captures arg "userId"
    When I call the traced sync function with userId 42
    Then the recorded span should have attribute "code.function.arg.userId" equal to 42

  @needs-otel-collector
  Scenario: on exception the span status is ERROR
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that raises an error
    When I call the traced sync function and it fails
    Then the operation should fail with RuntimeFailure
    And the recorded span status should be ERROR
    And the recorded span should include an exception event

  @needs-otel-collector
  Scenario: a span records the traced function and the error type of a failure
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that raises an error
    When I call the traced sync function and it fails
    Then the recorded span attribute "code.function.name" should end with ".work"
    And the recorded span should have attribute "error.type" equal to "RuntimeFailure"

  @needs-otel-collector
  Scenario: a handled client error span carries the ArchiNest error code as error type
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that raises NotFoundError
    When I call the traced sync function and it fails
    Then the operation should fail with NotFoundError
    And the recorded span should have attribute "error.type" equal to "NOT_FOUND"

  @needs-otel-collector
  Scenario: TraceRoot starts a new root trace
    Given OpenTelemetry is configured with the collector
    And an ambient parent span is active
    And a sync function decorated with TraceRoot named "root_work"
    When I call the traced root function under the ambient parent
    Then the root span trace id should differ from the ambient parent trace id

  @needs-otel-collector
  Scenario: TraceClass wraps public methods only
    Given OpenTelemetry is configured with the collector
    And a class decorated with TraceClass
    When I call the public method and the private method on the traced class
    Then a span named "TracedService.publicMethod" should be recorded
    And no span named "TracedService._privateMethod" should be recorded

  @needs-otel-collector
  Scenario: BaseError with client http status leaves span UNSET
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that raises NotFoundError
    When I call the traced sync function and it fails
    Then the recorded span status should be UNSET
    And the recorded span should include an exception event
    And the recorded span should have exactly 1 exception event

  @needs-otel-collector
  Scenario: failing span records exactly one exception event
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that raises an error
    When I call the traced sync function and it fails
    Then the recorded span should have exactly 1 exception event

  @needs-otel-collector
  Scenario: captureArgs redacts password arguments
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that captures arg "password"
    When I call the traced sync function with password "s3cret"
    Then the recorded span should have attribute "code.function.arg.password" equal to "***"

  @needs-otel-collector
  Scenario: captureArgs survives a payload with a circular reference
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that captures a payload with a circular reference
    When I call the traced sync function with a circular payload
    Then the operation should succeed
    And the recorded span should have attribute "code.function.arg.payload" equal to "{\"name\":\"loop\",\"self\":\"[Circular]\"}"

  @needs-otel-collector
  Scenario: captureArgs survives a payload that cannot be serialized
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan that captures a payload with a circular reference
    When I call the traced sync function with an unserializable payload
    Then the operation should succeed
    And the recorded span should have attribute "code.function.arg.payload" equal to "<unreadable>"

  @needs-otel-collector
  Scenario: static password attribute is redacted
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with TraceSpan and static attribute password "s3cret"
    When I call the traced sync function
    Then the recorded span should have attribute "password" equal to "***"

  @needs-otel-collector
  Scenario: manual spans record an exception event with ERROR status
    Given OpenTelemetry is configured with the collector
    And an active recording span named "manual_span"
    When I capture an exception on the current span
    Then the recorded span should include an exception event
    And the recorded span status should be ERROR

  @needs-otel-collector
  Scenario: MeasureDuration records histogram datapoints
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with MeasureDuration named "test.work.duration"
    When I call the measured sync function
    Then a histogram metric named "test.work.duration" should have datapoints

  @needs-otel-collector
  Scenario: CountCalls records counter datapoints
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with CountCalls named "test.work.calls"
    When I call the counted sync function
    Then a counter metric named "test.work.calls" should have datapoints
    And a counter metric named "test.work.calls" should have status "ok"

  @needs-otel-collector
  Scenario: MeasureDuration records ok status for a client error
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with MeasureDuration named "test.notfound.duration" that raises NotFoundError
    When I call the measured sync function and it fails
    Then the operation should fail with NotFoundError
    And a histogram metric named "test.notfound.duration" should have status "ok"
    And a histogram metric named "test.notfound.duration" should not have an error type

  @needs-otel-collector
  Scenario: MeasureDuration records error status and the error type for a failure
    Given OpenTelemetry is configured with the collector
    And a sync function decorated with MeasureDuration named "test.runtime.duration" that raises an error
    When I call the measured sync function and it fails
    Then a histogram metric named "test.runtime.duration" should have status "error"
    And a histogram metric named "test.runtime.duration" should have error type "RuntimeFailure"

  @needs-otel-collector
  Scenario Outline: <decorator> accepts async functions
    Given OpenTelemetry is configured with the collector
    When I apply <decorator> to an async function and call it
    Then the decorated function should return its result

    Examples:
      | decorator       |
      | MeasureDuration |
      | CountCalls      |
      | TraceSpan          |
      | TraceRoot      |

  @needs-otel-collector
  Scenario Outline: traces, metrics and logs reach the collector over <protocol>
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is configured with the collector over "<protocol>"
    When I emit a span, a metric and a log record
    Then the traces target should use protocol "<protocol>" and path "<traces path>"
    And the collector should receive the span, the metric and the log record

    Examples:
      | protocol      | traces path |
      | grpc          | /           |
      | http/protobuf | /v1/traces  |
      | http/json     | /v1/traces  |

  @needs-otel-collector
  Scenario: per-signal endpoint override wins over base
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured with a traces endpoint that overrides an unreachable base endpoint
    When I emit a span named "override_span"
    Then the traces target should come from "signal-endpoint"
    And a span named "override_span" should be recorded

  @needs-otel-collector
  Scenario: resource attributes include service name, version and environment
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured with service version "1.2.3", environment "test" and resource attribute "team=platform"
    When I emit a span named "resource_span"
    Then the tracer resource should include "deployment.environment.name" equal to "test"
    And the tracer resource should include "service.version" equal to "1.2.3"
    And the tracer resource should include "team" equal to "platform"
    And the tracer resource should include "service.instance.id" equal to "bdd-instance"

  @needs-otel-collector
  Scenario: sample ratio zero drops all spans
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured with sample ratio 0
    And a sync function decorated with TraceSpan named "unsampled_span"
    When I call the traced sync function
    Then no span named "unsampled_span" should be recorded

  @needs-otel-collector
  Scenario: traces disabled leaves the decorator as a no-op
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured with traces disabled
    And a sync function decorated with TraceSpan named "metrics_only_span"
    When I call the traced sync function
    Then no span named "metrics_only_span" should be recorded
    And the decorated function should return its result

  @needs-otel-collector
  Scenario: when OpenTelemetry is disabled TraceSpan is a no-op
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured as disabled
    And a sync function decorated with TraceSpan named "noop_span"
    When I call the traced sync function
    Then no span named "noop_span" should be recorded
    And OpenTelemetry should report that it is not started

  @needs-otel-collector
  Scenario: logs are exported through the structured logger
    Given OpenTelemetry is configured with the collector
    When I emit an INFO log message "otel-log-probe"
    Then a log record containing "otel-log-probe" should be exported
    And the log record "otel-log-probe" should have severity "INFO"

  @needs-otel-collector
  Scenario: log record carries the active span context
    Given OpenTelemetry is configured with the collector
    And an ambient parent span is active
    When I emit an INFO log message "otel-log-with-trace"
    Then the log record "otel-log-with-trace" should carry the ambient parent trace id and span id

  @needs-otel-collector
  Scenario: exported log attributes are redacted
    Given OpenTelemetry is configured with the collector
    When I emit an INFO log message "otel-log-redacted" with attribute "password" set to "s3cret"
    Then the log record "otel-log-redacted" should have attribute "password" equal to "***"

  @needs-otel-collector
  Scenario: an error log exports the exception attributes
    Given OpenTelemetry is configured with the collector
    When I emit an error log carrying a failure
    Then the log record "bdd failing log" should have attribute "exception.type" equal to "TypeError"
    And the log record "bdd failing log" should have attribute "exception.message" equal to "bad input"

  @needs-otel-collector
  Scenario: every metric instrument kind is exported
    Given OpenTelemetry is configured with the collector
    When I record every metric instrument kind
    Then a metric named "bdd.kind.counter" should be exported
    And a metric named "bdd.kind.updown" should be exported
    And a metric named "bdd.kind.gauge" should be exported
    And a metric named "bdd.kind.observable" should be exported
    And the exported histogram "bdd.kind.histogram" should use bucket bounds "0.5,1,2"

  @needs-otel-collector
  Scenario: force flush delivers spans before shutdown
    Given OpenTelemetry is configured with the collector
    When I emit a span named "flush_probe"
    And I force flush OpenTelemetry
    Then the span "flush_probe" should reach the collector without shutting down

  @needs-otel-collector
  Scenario: shutdown is idempotent and clears the handle
    Given OpenTelemetry is configured with the collector
    When I shut down OpenTelemetry twice
    Then OpenTelemetry should not be started

  @needs-otel-collector
  Scenario: starting twice returns the running handle
    Given OpenTelemetry is configured with the collector
    Then starting OpenTelemetry again should return the running handle

  @needs-otel-collector
  Scenario: metrics pull scrape exposes a recorded histogram
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured for pull-only metrics on a free port
    When I call a measured sync function named "test.pull.duration"
    Then the metrics pull scrape endpoint should return 200 containing "test_pull_duration"

  @needs-otel-collector
  Scenario: metrics pull shutdown stops the scrape
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured for pull-only metrics on a free port
    When I call a measured sync function named "test.pull.stop"
    Then the metrics pull scrape endpoint should return 200 containing "test_pull_stop"
    When I shut down OpenTelemetry once
    Then the metrics pull scrape port should refuse connections

  @needs-otel-collector
  Scenario: metrics pull disabled leaves the scrape port closed
    Given OpenTelemetry is configured with the collector
    And OpenTelemetry is reconfigured for OTLP metrics with a reserved pull port
    Then the metrics pull scrape port should refuse connections

  @needs-otel-collector
  Scenario: an ESM app started with the register entry exports HTTP server and client spans
    Given OpenTelemetry is configured with the collector
    When I run the plain HTTP fixture application with instrumentations "http"
    Then the fixture collector output should hold a server span and a client span in one trace
    And the fixture collector output should not hold the excluded path "/health/ready"

  @needs-otel-collector
  Scenario: instrumentations outside the configured list stay off
    Given OpenTelemetry is configured with the collector
    When I run the plain HTTP fixture application with instrumentations "pg"
    Then the fixture collector output should hold no spans

  @needs-otel-collector
  Scenario: a disabled application exports nothing
    Given OpenTelemetry is configured with the collector
    When I run the plain HTTP fixture application while OpenTelemetry is disabled
    Then the fixture collector output should hold no spans

  @needs-otel-collector
  Scenario: a Nest application exports correlated spans, logs and server metrics
    Given OpenTelemetry is configured with the collector
    When I run the Nest fixture application with logs exported
    Then the Nest fixture response status should be 200
    And the Nest handler span "OrdersController.show" should share the trace of the server span for "/orders/5"
    And the Nest log line and the exported log record should carry the server trace id
    And the Nest fixture should export HTTP server duration metrics

  @needs-otel-collector @needs-keycloak
  Scenario: Keycloak adapter calls emit HTTP client spans
    Given adapter spans are exported to the collector
    When I fetch the discovery document through the Keycloak adapter
    Then the collector should have a span with attribute "url.full" containing "/.well-known/openid-configuration"

  @needs-pushgateway
  Scenario: metrics pushgateway pushes and deletes on shutdown
    Given OpenTelemetry is configured for pushgateway metrics with a real Pushgateway
    When I initialize OpenTelemetry providers from config
    And I wait for a Pushgateway push
    Then the Pushgateway should have received a push for job "archinest-pushgateway-bdd"
    When I shut down OpenTelemetry providers
    Then the Pushgateway should no longer hold job "archinest-pushgateway-bdd"

  @needs-pushgateway
  Scenario: metrics pushgateway pushes recorded metrics
    Given OpenTelemetry is configured for pushgateway metrics with a real Pushgateway
    When I initialize OpenTelemetry providers from config
    And I call a measured sync function named "test.push.duration"
    Then the Pushgateway group for job "archinest-pushgateway-bdd" should contain a metric named "test_push_duration"

  @needs-pushgateway
  Scenario: metrics pushgateway applies the configured grouping key
    Given OpenTelemetry is configured for pushgateway metrics with a real Pushgateway
    When I initialize OpenTelemetry providers from config
    And I wait for a Pushgateway push
    Then the Pushgateway group for job "archinest-pushgateway-bdd" should carry label "instance" equal to "bdd"

  Scenario: metrics pushgateway push failure keeps providers
    Given OpenTelemetry is configured for pushgateway metrics with an unreachable Pushgateway
    When I initialize OpenTelemetry providers from config
    And I wait for a Pushgateway push attempt
    Then the OpenTelemetry meter provider should be available

  @needs-pushgateway
  Scenario: metrics pushgateway sends a last push on shutdown when it keeps its group
    Given OpenTelemetry is configured for pushgateway metrics with a real Pushgateway that keeps its group on shutdown
    When I initialize OpenTelemetry providers from config
    And I wait for a Pushgateway push
    And I note the Pushgateway push time for job "archinest-pushgateway-bdd"
    And I shut down OpenTelemetry providers
    Then the Pushgateway push time for job "archinest-pushgateway-bdd" should have advanced
    And the Pushgateway should still hold job "archinest-pushgateway-bdd"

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

  Scenario: Class instances are redacted and dates are left alone
    When I redact an object holding a Date and a class instance
    Then the Date should be returned unchanged and the class instance should be redacted

  Scenario: Headers are redacted by name
    When I redact the headers authorization "Bearer abc", cookie "sid=1" and accept "json"
    Then the redacted headers should be authorization "***", cookie "***" and accept "json"

  Scenario Outline: URLs have sensitive query parameters censored
    When I redact the URL "<url>"
    Then the redacted URL should be "<redacted>"

    Examples:
      | url                             | redacted                          |
      | /callback                       | /callback                         |
      | /callback?page=2                | /callback?page=2                  |
      | /callback?token=abc&page=2      | /callback?token=***&page=2        |
      | /callback?api%5Fkey=abc&flag    | /callback?api%5Fkey=***&flag      |
      | /callback?PASSWORD=x&secret=y   | /callback?PASSWORD=***&secret=*** |
      | /callback?bad%E0%A4%A=x&token=y | /callback?bad%E0%A4%A=x&token=*** |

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
      | x-api-key     | true      |
      | privateKey    | true      |
      | PRIVATE_KEY   | true      |
      | sessionId     | true      |
      | csrfToken     | true      |
      | name          | false     |

  Scenario Outline: A request id header value of <header> is turned into <picked>
    When I pick a request id from the header value "<header>"
    Then the picked request id should be "<picked>"

    Examples:
      | header          | picked          |
      | req-1           | req-1           |
      | trace:abc.def_9 | trace:abc.def_9 |

  Scenario Outline: An unusable request id header value is replaced
    When I pick a request id from the header value "<header>"
    Then the picked request id should be a generated UUID

    Examples:
      | header                                                                                                                             |
      | has spaces                                                                                                                         |
      | semi;colon                                                                                                                         |
      | <script>                                                                                                                           |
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
    Given TraceSpan in-memory function "indexed" capturing "userId" at index 0
    When I call the in-memory function with userId 9
    Then the in-memory span "indexed" should have attribute "code.function.arg.userId" equal to "9"

  Scenario: Long string arguments are captured whole
    Given TraceSpan in-memory function "long_string" capturing the payload
    When I call the in-memory function with a payload of 2000 characters
    Then the in-memory span "long_string" attribute "code.function.arg.payload" should be 2000 characters long

  Scenario: Long serialized object arguments are truncated
    Given TraceSpan in-memory function "long_object" capturing the payload
    When I call the in-memory function with an object payload holding 2000 characters
    Then the in-memory span "long_object" attribute "code.function.arg.payload" should be 1027 characters long
    And the in-memory span "long_object" should have attribute "code.function.arg.payload" ending with "..."

  Scenario: Object arguments are captured as JSON
    Given TraceSpan in-memory function "object_arg" capturing the payload
    When I call the in-memory function with the object payload "id"
    Then the in-memory span "object_arg" should have attribute "code.function.arg.payload" equal to '{"id":1}'

  Scenario: An undefined argument is captured as text
    Given TraceSpan in-memory function "undefined_arg" capturing the payload
    When I call the in-memory function with an undefined payload
    Then the in-memory span "undefined_arg" should have attribute "code.function.arg.payload" equal to "undefined"

  Scenario: Span kind and static attributes are applied
    Given TraceSpan in-memory function "client_call" with kind CLIENT and static attribute "peer.service" set to "billing"
    When I call the in-memory function with userId 1
    Then the in-memory span "client_call" should have kind 2
    And the in-memory span "client_call" should have attribute "peer.service" equal to "billing"

  Scenario: An async rejection ends the span with the error
    Given an async function decorated with TraceSpan that raises an error
    When I call the traced async function and it fails
    Then the operation should fail with RuntimeFailure
    And the in-memory span "Holder.work" should have status ERROR
    And the in-memory span "Holder.work" should have 1 exception event
    And the in-memory span "Holder.work" should have error type "RuntimeFailure"

  Scenario: TraceRoot starts a new trace that links to the caller
    Given an in-memory sync function decorated with TraceRoot named "fresh_root"
    When I call the in-memory function inside the ambient span "caller"
    Then the in-memory span "fresh_root" should link to the ambient span and start a new trace

  Scenario Outline: A <failure> failure is classified as <type> and recorded with status <status>
    When I record the failure "<failure>" on a span
    Then the failure should be classified as error type "<type>" and handled <handled>
    And the failure span should have status <status>

    Examples:
      | failure           | type           | handled | status |
      | NotFoundError     | NOT_FOUND      | true    | UNSET  |
      | InternalError     | INTERNAL_ERROR | false   | ERROR  |
      | Error             | Error          | false   | ERROR  |
      | HttpException 404 | HttpException  | true    | UNSET  |
      | HttpException 502 | HttpException  | false   | ERROR  |
      | string            | string         | false   | ERROR  |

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

  Scenario: gRPC request records an RPC span and handler metrics
    When an instrumented application calls its gRPC method with the propagators "tracecontext"
    Then the gRPC server has one server span for the call
    And the exported "rpc.server.call.duration" histogram counts the gRPC call

  Scenario: gRPC request tracks active requests and returns to zero
    When an instrumented application calls its gRPC method with the propagators "tracecontext"
    Then the exported "rpc.server.active_requests" counter nets to 0

  Scenario: HTTP and gRPC duration histograms share unit and buckets
    When an instrumented application calls its gRPC method with the propagators "tracecontext"
    Then the "app.http.server.request.duration" and "rpc.server.call.duration" histograms have the same unit and buckets

  Scenario: traceSpan wraps a plain function
    Given OpenTelemetry is running in memory
    When I call a plain function wrapped with traceSpan as "price_order"
    Then the span "price_order" should be exported once

  Scenario: measureDuration and countCalls wrap plain functions
    Given OpenTelemetry is running in memory
    When I call a plain function wrapped with countCalls "bdd.plain.calls" and measureDuration "bdd.plain.duration"
    Then the metric "bdd.plain.calls" should have a point with status "ok"
    And the metric "bdd.plain.duration" should have a point with status "ok"

  Scenario: A call that is aborted is counted as cancelled
    Given OpenTelemetry is running in memory
    When a plain function wrapped with countCalls "bdd.cancelled.calls" is aborted
    Then the metric "bdd.cancelled.calls" should have a point with status "cancelled"

  Scenario: async cancellation records cancelled metric status
    Given OpenTelemetry is running in memory
    When a plain function wrapped with traceSpan "cancel_span" and measureDuration "bdd.cancel.duration" is aborted
    Then the metric "bdd.cancel.duration" should have a point with status "cancelled"

  Scenario: async cancellation sets span ERROR status
    Given OpenTelemetry is running in memory
    When a plain function wrapped with traceSpan "cancel_span" and measureDuration "bdd.cancel.duration" is aborted
    Then the in-memory span "cancel_span" should have status ERROR
    And the in-memory span "cancel_span" should have error type "AbortError"

  Scenario: a failing metric instrument does not break the decorated function
    When I call a plain function wrapped with measureDuration whose histogram fails to record
    Then the measured function should still return its result

  Scenario Outline: A metric cardinality limit of <limit> folds extra attribute sets into the overflow series
    Given OpenTelemetry is running in memory with a metric cardinality limit of <limit>
    When I record <recorded> distinct attribute sets on a counter
    Then the counter should hold <series> series and <overflow> overflow series

    Examples: Cardinality limits
      | limit | recorded | series | overflow |
      | 3     | 6        | 3      | 1        |
      | 10    | 6        | 6      | 0        |

  Scenario: MeasureDuration can record milliseconds
    Given OpenTelemetry is running in memory
    When I call a plain function wrapped with measureDuration "bdd.millis" in milliseconds
    Then the metric "bdd.millis" should have the unit "ms"

  Scenario: TraceClass traces static methods and leaves excluded methods alone
    Given OpenTelemetry is running in memory
    When I call a static, a kept and an excluded method of a class decorated with TraceClass
    Then the exported span names should be "Report.build, Report.render"

  Scenario: A telemetry start that fails does not stop the application
    When I start OpenTelemetry with an endpoint that cannot be used
    Then the handle should report that it is not started

  Scenario: Process metrics are exported when system metrics are enabled
    Given OpenTelemetry is running in memory with system metrics
    Then the metric "process.cpu.time" should be collected
    And the metric "process.memory.usage" should be collected
