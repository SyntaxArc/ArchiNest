@needs-otel-collector
Feature: OpenTelemetry decorators
  As a developer
  I want tracing and metrics decorators backed by OpenTelemetry
  So that spans and instruments are recorded for observability

  Mirrors ArchiPy otel.feature. Every scenario starts the real SDK against the OpenTelemetry collector container and reads what the collector wrote through its file exporter. ArchiNest differences: decorators are Traced, TracedRoot, TracedClass, MeasureDuration and CountCalls; failures use the JavaScript error name as error.type; trace context is a link on TracedRoot spans; static span attributes are redacted by key like captured arguments. ArchiPy scenarios for FastAPI, gRPC, Temporal, Pushgateway, threads and the Python import machinery have no ArchiNest counterpart and are not ported.
  Not applicable from ArchiPy otel.feature, by reason. gRPC servers, interceptors and streaming (about 35 scenarios): ArchiNest has no gRPC server. Server-sent events over FastAPI (4) and FastAPI log records (3) and distributed FastAPI and gRPC traces (4): the Nest scenarios cover the HTTP server, and there is no gRPC. Metrics pushgateway (5): there is no push exporter, only OTLP and pull. Temporal replay-safe providers and plugins (9): no Temporal. Python runtime machinery: the threading instrumentor, the logging handler instrumentation, post-fork state, a missing dependency being a no-op, the no-op meter, the init retry back-off (2), shut down provider tracking, the adopted global tracer (3), partial exporter failure, concurrent histogram creation and the instrumentor version range scenarios for httpx2, SQLAlchemy and the Redis search guard (6). Not present in ArchiNest: the metric cardinality limit outline, async cancellation (2), capture_args masking the function's own argument error and a failing metric instrument. Covered in observability.feature and otel_resources_targets.feature: the OTLP endpoints and resources.

  Background:
    Given OpenTelemetry is configured with the collector

  Scenario: Traced creates a span with the expected name
    Given a sync function decorated with Traced named "load_user"
    When I call the traced sync function
    Then a span named "load_user" should be recorded

  Scenario: Traced creates a span for an async function
    Given an async function decorated with Traced named "load_user_async"
    When I call the traced async function
    Then a span named "load_user_async" should be recorded

  Scenario: captureArgs records named arguments as span attributes
    Given a sync function decorated with Traced that captures arg "userId"
    When I call the traced sync function with userId 42
    Then the recorded span should have attribute "code.function.arg.userId" equal to 42

  Scenario: on exception the span status is ERROR
    Given a sync function decorated with Traced that raises an error
    When I call the traced sync function and it fails
    Then the operation should fail with RuntimeFailure
    And the recorded span status should be ERROR
    And the recorded span should include an exception event

  Scenario: a span records the traced function and the error type of a failure
    Given a sync function decorated with Traced that raises an error
    When I call the traced sync function and it fails
    Then the recorded span attribute "code.function.name" should end with ".work"
    And the recorded span should have attribute "error.type" equal to "RuntimeFailure"

  Scenario: a handled client error span carries the ArchiNest error code as error type
    Given a sync function decorated with Traced that raises NotFoundError
    When I call the traced sync function and it fails
    Then the operation should fail with NotFoundError
    And the recorded span should have attribute "error.type" equal to "NOT_FOUND"

  Scenario: TracedRoot starts a new root trace
    Given an ambient parent span is active
    And a sync function decorated with TracedRoot named "root_work"
    When I call the traced root function under the ambient parent
    Then the root span trace id should differ from the ambient parent trace id

  Scenario: TracedClass wraps public methods only
    Given a class decorated with TracedClass
    When I call the public method and the private method on the traced class
    Then a span named "TracedService.publicMethod" should be recorded
    And no span named "TracedService._privateMethod" should be recorded

  Scenario: BaseError with client http status leaves span UNSET
    Given a sync function decorated with Traced that raises NotFoundError
    When I call the traced sync function and it fails
    Then the recorded span status should be UNSET
    And the recorded span should include an exception event
    And the recorded span should have exactly 1 exception event

  Scenario: failing span records exactly one exception event
    Given a sync function decorated with Traced that raises an error
    When I call the traced sync function and it fails
    Then the recorded span should have exactly 1 exception event

  Scenario: captureArgs redacts password arguments
    Given a sync function decorated with Traced that captures arg "password"
    When I call the traced sync function with password "s3cret"
    Then the recorded span should have attribute "code.function.arg.password" equal to "***"

  Scenario: captureArgs survives a payload with a circular reference
    Given a sync function decorated with Traced that captures a payload with a circular reference
    When I call the traced sync function with a circular payload
    Then the operation should succeed
    And the recorded span should have attribute "code.function.arg.payload" equal to "{\"name\":\"loop\",\"self\":\"[Circular]\"}"

  Scenario: captureArgs survives a payload that cannot be serialized
    Given a sync function decorated with Traced that captures a payload with a circular reference
    When I call the traced sync function with an unserializable payload
    Then the operation should succeed
    And the recorded span should have attribute "code.function.arg.payload" equal to "{ toJSON: [Function: toJSON] }"

  Scenario: static password attribute is redacted
    Given a sync function decorated with Traced and static attribute password "s3cret"
    When I call the traced sync function
    Then the recorded span should have attribute "password" equal to "***"

  Scenario: manual spans record an exception event with ERROR status
    Given an active recording span named "manual_span"
    When I capture an exception on the current span
    Then the recorded span should include an exception event
    And the recorded span status should be ERROR

  Scenario: MeasureDuration records histogram datapoints
    Given a sync function decorated with MeasureDuration named "test.work.duration"
    When I call the measured sync function
    Then a histogram metric named "test.work.duration" should have datapoints

  Scenario: CountCalls records counter datapoints
    Given a sync function decorated with CountCalls named "test.work.calls"
    When I call the counted sync function
    Then a counter metric named "test.work.calls" should have datapoints
    And a counter metric named "test.work.calls" should have status "ok"

  Scenario: MeasureDuration records ok status for a client error
    Given a sync function decorated with MeasureDuration named "test.notfound.duration" that raises NotFoundError
    When I call the measured sync function and it fails
    Then the operation should fail with NotFoundError
    And a histogram metric named "test.notfound.duration" should have status "ok"
    And a histogram metric named "test.notfound.duration" should not have an error type

  Scenario: MeasureDuration records error status and the error type for a failure
    Given a sync function decorated with MeasureDuration named "test.runtime.duration" that raises an error
    When I call the measured sync function and it fails
    Then a histogram metric named "test.runtime.duration" should have status "error"
    And a histogram metric named "test.runtime.duration" should have error type "RuntimeFailure"

  Scenario Outline: <decorator> accepts async functions
    When I apply <decorator> to an async function and call it
    Then the decorated function should return its result

    Examples:
      | decorator       |
      | MeasureDuration |
      | CountCalls      |
      | Traced          |
      | TracedRoot      |

  Scenario Outline: traces, metrics and logs reach the collector over <protocol>
    Given OpenTelemetry is configured with the collector over "<protocol>"
    When I emit a span, a metric and a log record
    Then the traces target should use protocol "<protocol>" and path "<traces path>"
    And the collector should receive the span, the metric and the log record

    Examples:
      | protocol      | traces path |
      | grpc          | /           |
      | http/protobuf | /v1/traces  |
      | http/json     | /v1/traces  |

  Scenario: per-signal endpoint override wins over base
    Given OpenTelemetry is reconfigured with a traces endpoint that overrides an unreachable base endpoint
    When I emit a span named "override_span"
    Then the traces target should come from "signal-endpoint"
    And a span named "override_span" should be recorded

  Scenario: resource attributes include service name, version and environment
    Given OpenTelemetry is reconfigured with service version "1.2.3", environment "test" and resource attribute "team=platform"
    When I emit a span named "resource_span"
    Then the tracer resource should include "deployment.environment.name" equal to "test"
    And the tracer resource should include "service.version" equal to "1.2.3"
    And the tracer resource should include "team" equal to "platform"
    And the tracer resource should include "service.instance.id" equal to "bdd-instance"

  Scenario: sample ratio zero drops all spans
    Given OpenTelemetry is reconfigured with sample ratio 0
    And a sync function decorated with Traced named "unsampled_span"
    When I call the traced sync function
    Then no span named "unsampled_span" should be recorded

  Scenario: traces disabled leaves the decorator as a no-op
    Given OpenTelemetry is reconfigured with traces disabled
    And a sync function decorated with Traced named "metrics_only_span"
    When I call the traced sync function
    Then no span named "metrics_only_span" should be recorded
    And the decorated function should return its result

  Scenario: when OpenTelemetry is disabled Traced is a no-op
    Given OpenTelemetry is reconfigured as disabled
    And a sync function decorated with Traced named "noop_span"
    When I call the traced sync function
    Then no span named "noop_span" should be recorded
    And OpenTelemetry should report that it is not started

  Scenario: logs are exported through the structured logger
    When I emit an INFO log message "otel-log-probe"
    Then a log record containing "otel-log-probe" should be exported
    And the log record "otel-log-probe" should have severity "INFO"

  Scenario: log record carries the active span context
    Given an ambient parent span is active
    When I emit an INFO log message "otel-log-with-trace"
    Then the log record "otel-log-with-trace" should carry the ambient parent trace id and span id

  Scenario: exported log attributes are redacted
    When I emit an INFO log message "otel-log-redacted" with attribute "password" set to "s3cret"
    Then the log record "otel-log-redacted" should have attribute "password" equal to "***"

  Scenario: an error log exports the exception attributes
    When I emit an error log carrying a failure
    Then the log record "bdd failing log" should have attribute "exception.type" equal to "TypeError"
    And the log record "bdd failing log" should have attribute "exception.message" equal to "bad input"

  Scenario: every metric instrument kind is exported
    When I record every metric instrument kind
    Then a metric named "bdd.kind.counter" should be exported
    And a metric named "bdd.kind.updown" should be exported
    And a metric named "bdd.kind.gauge" should be exported
    And a metric named "bdd.kind.observable" should be exported
    And the exported histogram "bdd.kind.histogram" should use bucket bounds "0.5,1,2"

  Scenario: force flush delivers spans before shutdown
    When I emit a span named "flush_probe"
    And I force flush OpenTelemetry
    Then the span "flush_probe" should reach the collector without shutting down

  Scenario: shutdown is idempotent and clears the handle
    When I shut down OpenTelemetry twice
    Then OpenTelemetry should not be started

  Scenario: starting twice returns the running handle
    Then starting OpenTelemetry again should return the running handle

  Scenario: metrics pull scrape exposes a recorded histogram
    Given OpenTelemetry is reconfigured for pull-only metrics on a free port
    When I call a measured sync function named "test.pull.duration"
    Then the metrics pull scrape endpoint should return 200 containing "test_pull_duration"

  Scenario: metrics pull shutdown stops the scrape
    Given OpenTelemetry is reconfigured for pull-only metrics on a free port
    When I call a measured sync function named "test.pull.stop"
    Then the metrics pull scrape endpoint should return 200 containing "test_pull_stop"
    When I shut down OpenTelemetry once
    Then the metrics pull scrape port should refuse connections

  Scenario: metrics pull disabled leaves the scrape port closed
    Given OpenTelemetry is reconfigured for OTLP metrics with a reserved pull port
    Then the metrics pull scrape port should refuse connections

  Scenario: an ESM app started with the register entry exports HTTP server and client spans
    When I run the plain HTTP fixture application with instrumentations "http"
    Then the fixture collector output should hold a server span and a client span in one trace
    And the fixture collector output should not hold the excluded path "/health/ready"

  Scenario: instrumentations outside the configured list stay off
    When I run the plain HTTP fixture application with instrumentations "pg"
    Then the fixture collector output should hold no spans

  Scenario: a disabled application exports nothing
    When I run the plain HTTP fixture application while OpenTelemetry is disabled
    Then the fixture collector output should hold no spans

  Scenario: a Nest application exports correlated spans, logs and server metrics
    When I run the Nest fixture application with logs exported
    Then the Nest fixture response status should be 200
    And the Nest handler span "OrdersController.show" should share the trace of the server span for "/orders/5"
    And the Nest log line and the exported log record should carry the server trace id
    And the Nest fixture should export HTTP server duration metrics
