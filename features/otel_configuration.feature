Feature: OpenTelemetry configuration
  As an operator
  I want the OpenTelemetry settings to be validated and resolved
  So that sampling, endpoints, resources and propagation follow my configuration

  Mirrors ArchiPy otel_configuration.feature. The FastAPI propagation scenarios are replaced by scenarios that send traceparent and B3 headers to a Nest route. The gRPC propagation scenarios run a separate Node process that starts the SDK through the register entry and exports over OTLP to a receiver in this process.
  The scenarios that build a tracer provider or an exporter start the real SDK from the config: the sampler, the batch processor and the span limits are read from the tracer provider it installed, and compression and headers are read from what a collector in this process received over gRPC or HTTP.
  Not applicable from ArchiPy: the async variants of the gRPC propagation scenarios (ArchiNest has one asynchronous server and client), the b3 install hint (the propagator is a dependency) and swapped-in runtimes (3). The TLS options of the exporters (2) are checked against real TLS collectors in packages/observability/test/otlp-grpc.spec.ts. The Pushgateway scenarios, including the grouping key, are in otel.feature.
  Differences from ArchiPy: OTEL_EXPORTER_OTLP_TIMEOUT is in milliseconds, as the OpenTelemetry specification says; sampler descriptions use the JavaScript SDK wording; the JavaScript SDK has no general attribute length limit, so the general limits apply to event and link attributes; a configuration resolves when it loads or when the SDK starts, not when the object is built.

  Scenario Outline: The configured sampler is the one the tracer provider uses
    Given an OpenTelemetry config built from:
      """
      {
        "TRACES_SAMPLER": "<sampler>",
        "TRACES_SAMPLE_RATIO": 0.25
      }
      """
    When the tracer provider is built from the config
    Then the sampler description contains "<description>"

    Examples:
      | sampler                  | description                              |
      | always_on                | AlwaysOnSampler                          |
      | always_off               | AlwaysOffSampler                         |
      | traceidratio             | TraceIdRatioBased{0.25}                  |
      | parentbased_always_on    | ParentBased{root=AlwaysOnSampler         |
      | parentbased_always_off   | ParentBased{root=AlwaysOffSampler        |
      | parentbased_traceidratio | ParentBased{root=TraceIdRatioBased{0.25} |

  Scenario: An unknown sampler is rejected
    Given an OpenTelemetry config built from:
      """
      {
        "TRACES_SAMPLER": "jaeger_remote"
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config has the issue "OTEL__TRACES_SAMPLER must be one of"

  Scenario: The default sampler keeps the parent decision and samples a tenth of new traces
    Given an OpenTelemetry config built from:
      """
      {}
      """
    When the tracer provider is built from the config
    Then the sampler description contains "ParentBased{root=TraceIdRatioBased{0.1}"

  Scenario: OpenTelemetry stays off until it is enabled
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then the effective setting "TRACES_SAMPLER" is "parentbased_traceidratio"
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.1
    And the effective setting "IS_ENABLED" is false

  Scenario: The span batch settings reach the batch processor
    Given an OpenTelemetry config built from:
      """
      {
        "SPAN_BATCH_MAX_QUEUE_SIZE": 100,
        "SPAN_BATCH_MAX_EXPORT_BATCH_SIZE": 20,
        "SPAN_BATCH_SCHEDULE_DELAY_MS": 250,
        "SPAN_BATCH_EXPORT_TIMEOUT_MS": 900
      }
      """
    When the tracer provider is built from the config
    Then the span batch processor holds queue 100, batch 20, delay 250 and timeout 900

  Scenario Outline: A sample ratio of <ratio> is <outcome>
    Given an OpenTelemetry config built from:
      """
      {
        "TRACES_SAMPLE_RATIO": <ratio>
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | ratio | outcome |
      | 0     | valid   |
      | 1     | valid   |
      | 0.5   | valid   |
      | 1.5   | invalid |
      | -0.1  | invalid |

  Scenario Outline: OTLP compression reaches the <protocol> exporters
    Given an OpenTelemetry config built from:
      """
      {
        "PROTOCOL": "<protocol>",
        "OTLP_COMPRESSION": "gzip"
      }
      """
    When the OTLP exporters are created from the config
    Then every OTLP exporter compresses with gzip

    Examples:
      | protocol      |
      | grpc          |
      | http/protobuf |
      | http/json     |

  Scenario Outline: The <protocol> exporters do not compress by default
    Given an OpenTelemetry config built from:
      """
      {
        "PROTOCOL": "<protocol>"
      }
      """
    When the OTLP exporters are created from the config
    Then no OTLP exporter compresses

    Examples:
      | protocol      |
      | grpc          |
      | http/protobuf |

  Scenario Outline: OTLP compression <compression> is <outcome>
    Given an OpenTelemetry config built from:
      """
      {
        "OTLP_COMPRESSION": "<compression>"
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | compression | outcome |
      | none        | valid   |
      | gzip        | valid   |
      | zstd        | invalid |

  Scenario Outline: The <protocol> protocol is <outcome>
    Given an OpenTelemetry config built from:
      """
      {
        "PROTOCOL": "<protocol>"
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | protocol       | outcome |
      | grpc           | valid   |
      | http/protobuf  | valid   |
      | http/json      | valid   |
      | carrier-pigeon | invalid |

  Scenario Outline: The propagators follow the configuration
    Given an OpenTelemetry config built from:
      """
      {
        "PROPAGATORS": <propagators>
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | propagators                 | outcome |
      | ["tracecontext", "baggage"] | valid   |
      | ["b3"]                      | valid   |
      | ["b3multi"]                 | valid   |
      | ["none"]                    | valid   |
      | ["tracecontext", "zipkin"]  | invalid |

  Scenario Outline: The instrumentation <name> is <outcome>
    Given an OpenTelemetry config built from:
      """
      {
        "INSTRUMENTATIONS": ["<name>"]
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | name    | outcome |
      | http    | valid   |
      | nestjs  | valid   |
      | pg      | valid   |
      | ioredis | valid   |
      | redis   | valid   |
      | undici  | valid   |
      | typeorm | valid   |
      | prisma  | valid   |
      | kafka   | valid   |
      | celery  | invalid |

  Scenario: The duration histogram buckets come from the configuration
    Given the OpenTelemetry environment variables:
      | name                             | value      |
      | OTEL__METRICS_DURATION_BUCKETS_S | 0.1, 1, 10 |
    When the OpenTelemetry configuration is loaded from the environment
    Then the effective setting "METRICS_DURATION_BUCKETS_S" is [0.1, 1, 10]

  Scenario Outline: Duration buckets <buckets> are <outcome>
    Given an OpenTelemetry config built from:
      """
      {
        "METRICS_DURATION_BUCKETS_S": <buckets>
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is <outcome>

    Examples:
      | buckets      | outcome |
      | ["0.1", "1"] | valid   |
      | ["1", "0.1"] | invalid |
      | ["0", "1"]   | invalid |
      | ["abc"]      | invalid |
      | ["-1"]       | invalid |

  Scenario: The settings load from SECTION__FIELD environment variables
    Given the OpenTelemetry environment variables:
      | name                      | value                   |
      | OTEL__IS_ENABLED          | true                    |
      | OTEL__SERVICE_NAME        | orders                  |
      | OTEL__PROTOCOL            | http/protobuf           |
      | OTEL__OTLP_ENDPOINT       | http://collector:4318   |
      | OTEL__OTLP_HEADERS        | x-team=core, x-env=prod |
      | OTEL__TRACES_SAMPLE_RATIO | 0.5                     |
      | OTEL__METRICS_ENABLED     | false                   |
      | OTEL__INSTRUMENTATIONS    | http,pg                 |
    When the OpenTelemetry configuration is loaded from the environment
    Then the effective setting "IS_ENABLED" is true
    And the effective setting "SERVICE_NAME" is "orders"
    And the effective setting "PROTOCOL" is "http/protobuf"
    And the effective setting "OTLP_HEADERS" is {"x-team": "core", "x-env": "prod"}
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.5
    And the effective setting "METRICS_ENABLED" is false
    And the effective setting "INSTRUMENTATIONS" is ["http", "pg"]

  Scenario: Invalid environment values are all reported when the configuration loads
    Given the OpenTelemetry environment variables:
      | name                      | value               |
      | OTEL__PROTOCOL            | carrier-pigeon      |
      | OTEL__TRACES_SAMPLE_RATIO | 1.5                 |
      | OTEL__OTLP_ENDPOINT       | localhost:4317      |
      | OTEL__PROPAGATORS         | tracecontext,zipkin |
    When the OpenTelemetry configuration is loaded from the environment
    Then the operation should fail with ConfigError
    And the OpenTelemetry configuration issues include "OTEL__PROTOCOL must be one of grpc, http/protobuf, http/json"
    And the OpenTelemetry configuration issues include "OTEL__TRACES_SAMPLE_RATIO must be between 0 and 1"
    And the OpenTelemetry configuration issues include "OTEL__OTLP_ENDPOINT must be an http or https URL"
    And the OpenTelemetry configuration issues include "zipkin"

  Scenario: An unknown OTEL variable is reported
    Given the OpenTelemetry environment variables:
      | name              | value |
      | OTEL__NOT_A_FIELD | 1     |
    When the OpenTelemetry configuration is loaded from the environment
    Then the operation should fail with ConfigError
    And the OpenTelemetry configuration issues include "OTEL__NOT_A_FIELD does not match any config field"

  Scenario: APM credentials are mutually exclusive and need a server
    Given an OpenTelemetry config built from:
      """
      {
        "APM_SECRET_TOKEN": "abc",
        "APM_API_KEY": "def"
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config has the issue "OTEL__APM_SECRET_TOKEN and OTEL__APM_API_KEY are mutually exclusive"
    And the OpenTelemetry config has the issue "OTEL__APM_SERVER_URL is required when an APM credential is set"

  Scenario: The Sentry DSN, excluded URL patterns and numeric bounds are validated
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "not-a-dsn",
        "EXCLUDED_URLS": ["("],
        "TIMEOUT": 0,
        "METRIC_EXPORT_INTERVAL_MS": 0,
        "METRICS_PULL_PORT": 70000
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config has the issue "OTEL__SENTRY_DSN must look like https://<key>@<host>/<project>"
    And the OpenTelemetry config has the issue "OTEL__EXCLUDED_URLS entries must be valid regular expressions"
    And the OpenTelemetry config has the issue "OTEL__TIMEOUT must be at least 0.1 seconds"
    And the OpenTelemetry config has the issue "OTEL__METRIC_EXPORT_INTERVAL_MS must be an integer of at least 1"
    And the OpenTelemetry config has the issue "OTEL__METRICS_PULL_PORT must be an integer between 0 and 65535"

  Scenario: An enabled config needs some endpoint
    Given an OpenTelemetry config built from:
      """
      {
        "IS_ENABLED": true,
        "OTLP_ENDPOINT": ""
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config has the issue "OTEL__OTLP_ENDPOINT must be set when OTEL__IS_ENABLED is true"
    When the Sentry DSN "https://abc@o1.ingest.sentry.io/42" is set on the config
    And the OpenTelemetry config is validated
    Then the OpenTelemetry config is valid

  Scenario Outline: The Sentry DSN <dsn> is <outcome>
    Then the Sentry DSN "<dsn>" is <outcome> for the DSN check

    Examples:
      | dsn                                | outcome |
      | https://abc@o1.ingest.sentry.io/42 | valid   |
      | http://abc@localhost:9000/1        | valid   |
      | https://o1.ingest.sentry.io/42     | invalid |
      | https://abc@o1.ingest.sentry.io    | invalid |
      | ftp://abc@host/1                   | invalid |
      | nonsense                           | invalid |

  Scenario: Sensitive field names are redacted by default
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then the effective setting "REDACT_CENSOR" is "***"
    And the default redact fields include "password", "private_key", "session" and "csrf"

  Scenario: The standard environment variables fill in unset settings
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                           | value                 |
      | OTEL_EXPORTER_OTLP_ENDPOINT    | http://collector:4318 |
      | OTEL_EXPORTER_OTLP_PROTOCOL    | http/protobuf         |
      | OTEL_EXPORTER_OTLP_HEADERS     | a=b,c=d               |
      | OTEL_EXPORTER_OTLP_TIMEOUT     | 3000                  |
      | OTEL_EXPORTER_OTLP_COMPRESSION | gzip                  |
      | OTEL_TRACES_SAMPLER            | traceidratio          |
      | OTEL_TRACES_SAMPLER_ARG        | 0.5                   |
      | OTEL_PROPAGATORS               | tracecontext          |
      | OTEL_BSP_MAX_QUEUE_SIZE        | 2000                  |
      | OTEL_BLRP_SCHEDULE_DELAY       | 250                   |
      | OTEL_METRIC_EXPORT_INTERVAL    | 15000                 |
      | OTEL_SERVICE_NAME              | env-service           |
    When the standard environment is applied
    Then the effective setting "OTLP_ENDPOINT" is "http://collector:4318"
    And the effective setting "PROTOCOL" is "http/protobuf"
    And the effective setting "OTLP_HEADERS" is {"a": "b", "c": "d"}
    And the effective setting "TIMEOUT" is 3
    And the effective setting "OTLP_COMPRESSION" is "gzip"
    And the effective setting "TRACES_SAMPLER" is "traceidratio"
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.5
    And the effective setting "PROPAGATORS" is ["tracecontext"]
    And the effective setting "SPAN_BATCH_MAX_QUEUE_SIZE" is 2000
    And the effective setting "LOG_BATCH_SCHEDULE_DELAY_MS" is 250
    And the effective setting "METRIC_EXPORT_INTERVAL_MS" is 15000
    And the effective setting "SERVICE_NAME" is "env-service"

  Scenario: Per-signal endpoints come from the standard variables and the resource variable stays with the resource
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                                | value                  |
      | OTEL_EXPORTER_OTLP_TRACES_ENDPOINT  | http://traces:4318     |
      | OTEL_EXPORTER_OTLP_METRICS_ENDPOINT | http://metrics:4318    |
      | OTEL_EXPORTER_OTLP_LOGS_ENDPOINT    | http://logs:4318       |
      | OTEL_RESOURCE_ATTRIBUTES            | team=core,tier=backend |
    When the standard environment is applied
    Then the effective setting "TRACES_ENDPOINT" is "http://traces:4318"
    And the effective setting "METRICS_ENDPOINT" is "http://metrics:4318"
    And the effective setting "LOGS_ENDPOINT" is "http://logs:4318"
    And the effective setting "RESOURCE_ATTRIBUTES" is {}

  Scenario: The resource reads the standard resource variables whether or not the config asks for the others
    Given an OpenTelemetry config built from:
      """
      {
        "RESOURCE_ATTRIBUTES": {
          "tier": "pinned"
        }
      }
      """
    And the process environment:
      | name                     | value                  |
      | OTEL_RESOURCE_ATTRIBUTES | team=core,tier=backend |
      | OTEL_SERVICE_NAME        | env-service            |
    When the resource is created from the config
    Then the resource attribute "team" is "core"
    And the resource attribute "tier" is "pinned"
    And the resource attribute "service.name" is "env-service"

  Scenario: The standard variables are ignored unless the config asks for them
    Given the OpenTelemetry environment variables:
      | name                        | value                 |
      | OTEL_EXPORTER_OTLP_ENDPOINT | http://collector:4318 |
    When the observability configuration is loaded from the environment
    Then the effective setting "OTLP_ENDPOINT" is "http://localhost:4317"

  Scenario: The standard variables apply when the environment asks for them
    Given the OpenTelemetry environment variables:
      | name                        | value                 |
      | OTEL__USE_STANDARD_ENV      | true                  |
      | OTEL_EXPORTER_OTLP_ENDPOINT | http://collector:4318 |
    When the observability configuration is loaded from the environment
    Then the effective setting "OTLP_ENDPOINT" is "http://collector:4318"

  Scenario: Invalid standard values are ignored and the rest still apply
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                           | value         |
      | OTEL_EXPORTER_OTLP_COMPRESSION | zstd          |
      | OTEL_TRACES_SAMPLER            | jaeger_remote |
      | OTEL_BSP_MAX_QUEUE_SIZE        | many          |
      | OTEL_BSP_SCHEDULE_DELAY        | 750           |
      | OTEL_EXPORTER_OTLP_TIMEOUT     | many          |
      | OTEL_TRACES_SAMPLER_ARG        | 7             |
      | OTEL_METRIC_EXPORT_INTERVAL    | 750           |
    When the standard environment is applied
    Then the effective setting "OTLP_COMPRESSION" is "none"
    And the effective setting "TRACES_SAMPLER" is "parentbased_traceidratio"
    And the effective setting "SPAN_BATCH_MAX_QUEUE_SIZE" is 4096
    And the effective setting "SPAN_BATCH_SCHEDULE_DELAY_MS" is 750
    And the effective setting "TIMEOUT" is 10
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.1
    And the effective setting "METRIC_EXPORT_INTERVAL_MS" is 750

  Scenario: Values that are valid alone but invalid together are all ignored
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true,
        "SPAN_BATCH_MAX_EXPORT_BATCH_SIZE": 500
      }
      """
    And the standard OTEL environment:
      | name                    | value |
      | OTEL_BSP_MAX_QUEUE_SIZE | 10    |
      | OTEL_BSP_SCHEDULE_DELAY | 750   |
    When the standard environment is applied
    Then the effective setting "SPAN_BATCH_MAX_QUEUE_SIZE" is 4096
    And the effective setting "SPAN_BATCH_SCHEDULE_DELAY_MS" is 5000

  Scenario: An explicitly set field wins over the standard variable
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true,
        "SERVICE_NAME": "explicit",
        "TRACES_SAMPLE_RATIO": 0.3
      }
      """
    And the standard OTEL environment:
      | name                    | value        |
      | OTEL_SERVICE_NAME       | env-service  |
      | OTEL_TRACES_SAMPLER     | traceidratio |
      | OTEL_TRACES_SAMPLER_ARG | 0.9          |
    When the standard environment is applied
    Then the effective setting "SERVICE_NAME" is "explicit"
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.3
    And the effective setting "TRACES_SAMPLER" is "traceidratio"

  Scenario Outline: OTEL_TRACES_SAMPLER_ARG with the sampler <sampler> from the environment leaves the ratio at <ratio>
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                    | value     |
      | OTEL_TRACES_SAMPLER     | <sampler> |
      | OTEL_TRACES_SAMPLER_ARG | 0.5       |
    When the standard environment is applied
    Then the effective setting "TRACES_SAMPLE_RATIO" is <ratio>

    Examples:
      | sampler                  | ratio |
      | traceidratio             | 0.5   |
      | parentbased_traceidratio | 0.5   |
      | always_on                | 0.1   |
      | parentbased_always_off   | 0.1   |

  Scenario Outline: OTEL_SDK_DISABLED switches OpenTelemetry off only for a config that reads the standard variables
    Given an OpenTelemetry config built from:
      """
      {"IS_ENABLED": true, "USE_STANDARD_ENV": <reads>}
      """
    And the standard OTEL environment:
      | name              | value   |
      | OTEL_SDK_DISABLED | <value> |
    Then the OpenTelemetry SDK is <state>

    Examples:
      | reads | value | state    |
      | true  | true  | disabled |
      | true  | True  | disabled |
      | true  | false | enabled  |
      | false | true  | enabled  |

  @needs-otel-collector
  Scenario Outline: A trace sent as <header> continues through a Nest route with the propagators <propagators>
    When I send a request carrying "<header>" to the Nest fixture application with the propagators "<propagators>"
    Then the server span of the Nest fixture application should continue the sent trace

    Examples:
      | header       | propagators          |
      | traceparent  | tracecontext,baggage |
      | b3           | b3                   |
      | x-b3-traceid | b3multi              |

  @needs-otel-collector
  Scenario: A trace sent as b3 is ignored when only the W3C propagators are configured
    When I send a request carrying "b3" to the Nest fixture application with the propagators "tracecontext"
    Then the server span of the Nest fixture application should start a new trace

  Scenario Outline: A gRPC call carries the trace in <header> metadata
    When an instrumented application calls its gRPC method with the propagators "<propagator>"
    Then the gRPC server received the metadata key "<header>" and not "<other>"
    And the gRPC server span is a child of the gRPC client span

    Examples:
      | propagator   | header      | other       |
      | b3           | b3          | traceparent |
      | tracecontext | traceparent | b3          |

  Scenario Outline: A trace sent to Nest as <header> continues through a gRPC call
    When an instrumented application that calls gRPC is requested with the header <header> "<value>" and the propagators "<propagator>"
    Then every exported span belongs to trace "0af7651916cd43dd8448eb211c80319c"
    And the gRPC server span is a child of the gRPC client span

    Examples:
      | propagator   | header      | value                                                   |
      | b3           | b3          | 0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-1     |
      | tracecontext | traceparent | 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01 |

  Scenario Outline: The <signal> target resolves to <url> from <source>
    Given an OTLP configuration with protocol "<protocol>" and endpoint "<endpoint>"
    And the APM server "<apm>" with secret token "<secret>" and API key "<key>"
    And the Sentry DSN "<dsn>" and the traces endpoint "<override>"
    When I resolve the <signal> target
    Then the target should have url "<url>", source "<source>" and authorization "<authorization>"

    Examples:
      | signal  | protocol      | endpoint          | apm             | secret | key | dsn                               | override             | url                                                          | source          | authorization         |
      | traces  | grpc          | http://otel:4317  |                 |        |     |                                   |                      | http://otel:4317                                             | otlp-endpoint   | none                  |
      | traces  | http/protobuf | http://otel:4318/ |                 |        |     |                                   |                      | http://otel:4318/v1/traces                                   | otlp-endpoint   | none                  |
      | metrics | http/json     | http://otel:4318  |                 |        |     |                                   |                      | http://otel:4318/v1/metrics                                  | otlp-endpoint   | none                  |
      | logs    | http/protobuf | http://otel:4318  |                 |        |     |                                   |                      | http://otel:4318/v1/logs                                     | otlp-endpoint   | none                  |
      | traces  | http/protobuf | http://otel:4318  |                 |        |     |                                   | http://edge:9/custom | http://edge:9/custom                                         | signal-endpoint | none                  |
      | traces  | http/protobuf | http://otel:4318  | http://apm:8200 | tok    |     |                                   |                      | http://apm:8200/v1/traces                                    | apm             | Bearer tok            |
      | traces  | http/protobuf | http://otel:4318  | http://apm:8200 |        | k1  |                                   |                      | http://apm:8200/v1/traces                                    | apm             | ApiKey k1             |
      | traces  | grpc          | http://otel:4317  | http://apm:8200 |        |     |                                   |                      | http://apm:8200                                              | apm             | none                  |
      | traces  | grpc          | http://otel:4317  |                 |        |     | https://pub@sentry.example.com/42 |                      | https://sentry.example.com/api/42/integration/otlp/v1/traces | sentry          | sentry sentry_key=pub |
      | logs    | grpc          | http://otel:4317  |                 |        |     | https://pub@sentry.example.com/42 |                      | https://sentry.example.com/api/42/integration/otlp/v1/logs   | sentry          | sentry sentry_key=pub |
      | metrics | grpc          | http://otel:4317  |                 |        |     | https://pub@sentry.example.com/42 |                      | none                                                         | none            | none                  |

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
      | name                                | value            | field                     | expected         |
      | OTEL_SERVICE_NAME                   | checkout         | SERVICE_NAME              | checkout         |
      | OTEL_EXPORTER_OTLP_ENDPOINT         | http://otel:4318 | OTLP_ENDPOINT             | http://otel:4318 |
      | OTEL_EXPORTER_OTLP_TRACES_ENDPOINT  | http://t:4318/x  | TRACES_ENDPOINT           | http://t:4318/x  |
      | OTEL_EXPORTER_OTLP_METRICS_ENDPOINT | http://m:4318/x  | METRICS_ENDPOINT          | http://m:4318/x  |
      | OTEL_EXPORTER_OTLP_LOGS_ENDPOINT    | http://l:4318/x  | LOGS_ENDPOINT             | http://l:4318/x  |
      | OTEL_EXPORTER_OTLP_PROTOCOL         | http/json        | PROTOCOL                  | http/json        |
      | OTEL_EXPORTER_OTLP_PROTOCOL         | carrier-pigeon   | PROTOCOL                  | grpc             |
      | OTEL_EXPORTER_OTLP_HEADERS          | a=1,b=2          | OTLP_HEADERS              | a=1,b=2          |
      | OTEL_EXPORTER_OTLP_COMPRESSION      | gzip             | OTLP_COMPRESSION          | gzip             |
      | OTEL_EXPORTER_OTLP_TIMEOUT          | 2500             | TIMEOUT                   | 2.5              |
      | OTEL_EXPORTER_OTLP_TIMEOUT          | soon             | TIMEOUT                   | 10               |
      | OTEL_TRACES_SAMPLER                 | always_off       | TRACES_SAMPLER            | always_off       |
      | OTEL_PROPAGATORS                    | b3,baggage       | PROPAGATORS               | b3,baggage       |
      | OTEL_METRIC_EXPORT_INTERVAL         | 5000             | METRIC_EXPORT_INTERVAL_MS | 5000             |
      | OTEL_SDK_DISABLED                   | true             | IS_ENABLED                | false            |

  Scenario: A value that was set explicitly wins over the standard variable
    Given an OpenTelemetry section with SERVICE_NAME "explicit"
    When I apply the standard environment variable "OTEL_SERVICE_NAME" with the value "from-env"
    Then the section field "SERVICE_NAME" should be "explicit"

  Scenario: Prefixed variables are loaded into typed sections
    When I load the observability config from "OTEL__IS_ENABLED=true;OTEL__SERVICE_NAME=orders;OTEL__OTLP_HEADERS=a=1,b=2;OTEL__METRIC_EXPORT_INTERVAL_MS=2500;APP_NAME=shop"
    Then the loaded config field "OTEL.IS_ENABLED" should be "true"
    And the loaded config field "OTEL.SERVICE_NAME" should be "orders"
    And the loaded config field "OTEL.OTLP_HEADERS" should be "a=1,b=2"
    And the loaded config field "OTEL.METRIC_EXPORT_INTERVAL_MS" should be "2500"
    And the loaded config field "APP_NAME" should be "shop"

  Scenario: Standard variables fill unset fields when the opt-in flag is on
    When I load the observability config from "OTEL__USE_STANDARD_ENV=true;OTEL_SERVICE_NAME=std-service;OTEL_EXPORTER_OTLP_ENDPOINT=http://std:4317"
    Then the loaded config field "OTEL.SERVICE_NAME" should be "std-service"
    And the loaded config field "OTEL.OTLP_ENDPOINT" should be "http://std:4317"

  Scenario: Standard variables are ignored without the opt-in flag
    When I load the observability config from "APP_NAME=shop;OTEL_SERVICE_NAME=std-service"
    Then the loaded config field "OTEL.SERVICE_NAME" should be "shop"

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

  Scenario: The service name is unknown until something names it
    When I resolve the service without a name
    Then the resolved service should be "unknown_service", version "none" and environment "none"

  Scenario: The resource carries the service identity and the detected attributes
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders",
        "SERVICE_VERSION": "1.2.3",
        "ENVIRONMENT": "staging",
        "RESOURCE_ATTRIBUTES": {"team": "core"}
      }
      """
    When the resource is created from the config
    Then the resource attribute "service.name" is "orders"
    And the resource attribute "service.version" is "1.2.3"
    And the resource attribute "deployment.environment.name" is "staging"
    And the resource attribute "team" is "core"
    And the resource has the attribute "host.name"
    And the resource has the attribute "os.type"

  Scenario: The service instance id is generated when it is not configured
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders"
      }
      """
    When the resource is created from the config
    Then the resource has the attribute "service.instance.id"

  Scenario: A configured service instance id wins over the generated one
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders",
        "SERVICE_INSTANCE_ID": "replica-7"
      }
      """
    When the resource is created from the config
    Then the resource attribute "service.instance.id" is "replica-7"

  Scenario: The process detector is opt-in
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders"
      }
      """
    When the resource is created from the config
    Then the resource does not have the attribute "process.pid"
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders",
        "RESOURCE_DETECTORS": ["process"]
      }
      """
    When the resource is created from the config
    Then the resource has the attribute "process.pid"

  Scenario: Explicit settings win over detected attributes
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders",
        "RESOURCE_ATTRIBUTES": {"host.name": "override-host"}
      }
      """
    When the resource is created from the config
    Then the resource attribute "host.name" is "override-host"

  Scenario: The service identity falls back to APP_NAME and ENVIRONMENT
    Given the OpenTelemetry environment variables:
      | name        | value      |
      | APP_NAME    | billing    |
      | ENVIRONMENT | PRODUCTION |
    When the OpenTelemetry configuration is loaded from the environment
    And the resource is created from the config
    Then the resource attribute "service.name" is "billing"
    And the resource attribute "deployment.environment.name" is "PRODUCTION"
    And the resource does not have the attribute "service.version"

  Scenario: An unnamed service is reported as unknown
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then the resolved service name is "unknown_service"

  Scenario Outline: The OTLP target of the <signal> signal is resolved from <source>
    Given an OpenTelemetry config built from:
      """
      <config>
      """
    When the OTLP target of the <signal> signal is resolved
    Then the OTLP target url is "<url>"
    And the OTLP target protocol is "<protocol>"
    And the OTLP target source is "<source>"

    Examples:
      | signal  | source          | protocol      | url                                                           | config                                                                   |
      | traces  | otlp-endpoint   | grpc          | http://localhost:4317                                         | {}                                                                       |
      | traces  | otlp-endpoint   | http/protobuf | http://collector:4318/v1/traces                               | {"PROTOCOL": "http/protobuf", "OTLP_ENDPOINT": "http://collector:4318/"} |
      | metrics | otlp-endpoint   | http/json     | http://collector:4318/v1/metrics                              | {"PROTOCOL": "http/json", "OTLP_ENDPOINT": "http://collector:4318"}      |
      | logs    | signal-endpoint | grpc          | http://logs:4317                                              | {"LOGS_ENDPOINT": "http://logs:4317"}                                    |
      | traces  | sentry          | http/protobuf | https://o1.ingest.sentry.io/api/42/integration/otlp/v1/traces | {"SENTRY_DSN": "https://abc@o1.ingest.sentry.io/42"}                     |
      | traces  | apm             | grpc          | http://apm:8200                                               | {"APM_SERVER_URL": "http://apm:8200"}                                    |
      | logs    | apm             | http/protobuf | http://apm:8200/v1/logs                                       | {"APM_SERVER_URL": "http://apm:8200", "PROTOCOL": "http/protobuf"}       |

  Scenario: Sentry does not receive metrics
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "https://abc@o1.ingest.sentry.io/42"
      }
      """
    When the OTLP target of the metrics signal is resolved
    Then there is no OTLP target

  Scenario: Sentry authenticates with the public key of the DSN
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "https://abc@o1.ingest.sentry.io/42",
        "OTLP_HEADERS": {"x-team": "core"}
      }
      """
    When the OTLP target of the traces signal is resolved
    Then the OTLP target header "x-sentry-auth" is "sentry sentry_key=abc"
    And the OTLP target header "x-team" is "core"

  Scenario Outline: APM credentials become the <kind> authorization header
    Given an OpenTelemetry config built from:
      """
      {
        "APM_SERVER_URL": "http://apm:8200",
        "<field>": "s3cret"
      }
      """
    When the OTLP target of the traces signal is resolved
    Then the OTLP target header "Authorization" is "<header>"

    Examples:
      | kind    | field            | header        |
      | bearer  | APM_SECRET_TOKEN | Bearer s3cret |
      | api key | APM_API_KEY      | ApiKey s3cret |

  Scenario: A malformed Sentry DSN is refused when resolving the target
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "https://o1.ingest.sentry.io/42"
      }
      """
    When the OTLP target of the traces signal is resolved
    Then the operation should fail with TypeError

  Scenario Outline: Per-signal OTLP headers replace the shared headers for their signal only
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                               | value                                                   |
      | OTEL_EXPORTER_OTLP_PROTOCOL        | http/protobuf                                           |
      | OTEL_EXPORTER_OTLP_HEADERS         | Authorization=Bearer shared                             |
      | OTEL_EXPORTER_OTLP_METRICS_HEADERS | Authorization=Basic abc,X-Scope-OrgID=org,Tenant-ID=org |
    When the standard environment is applied
    Then the effective setting "METRICS_HEADERS" is {"authorization": "Basic abc", "x-scope-orgid": "org", "tenant-id": "org"}
    And the effective setting "TRACES_HEADERS" is null
    And the <signal> exporter built from the effective config sends the headers <headers>

    Examples:
      | signal  | headers                                                                    |
      | traces  | {"Authorization": "Bearer shared"}                                         |
      | logs    | {"Authorization": "Bearer shared"}                                         |
      | metrics | {"Authorization": "Basic abc", "X-Scope-OrgID": "org", "Tenant-ID": "org"} |

  Scenario: Every per-signal header variable maps to its own setting
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                              | value                  |
      | OTEL_EXPORTER_OTLP_TRACES_HEADERS | Authorization=Bearer t |
      | OTEL_EXPORTER_OTLP_LOGS_HEADERS   | Authorization=Bearer l |
    When the standard environment is applied
    Then the effective setting "TRACES_HEADERS" is {"authorization": "Bearer t"}
    And the effective setting "LOGS_HEADERS" is {"authorization": "Bearer l"}
    And the effective setting "METRICS_HEADERS" is null
    And the effective setting "OTLP_HEADERS" is {}

  Scenario: Span and attribute limits from the standard variables reach the tracer provider
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                                   | value |
      | OTEL_ATTRIBUTE_COUNT_LIMIT             | 40    |
      | OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT      | 200   |
      | OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT        | 30    |
      | OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT | 100   |
      | OTEL_SPAN_EVENT_COUNT_LIMIT            | 10    |
      | OTEL_SPAN_LINK_COUNT_LIMIT             | 5     |
    When the standard environment is applied
    Then the effective setting "ATTRIBUTE_COUNT_LIMIT" is 40
    And the effective setting "ATTRIBUTE_VALUE_LENGTH_LIMIT" is 200
    And the effective setting "SPAN_ATTRIBUTE_COUNT_LIMIT" is 30
    And the effective setting "SPAN_LINK_COUNT_LIMIT" is 5
    When the tracer provider is built from the effective config
    Then the span limits are span attributes 30, span attribute length 100, event and link attributes 40, events 10 and links 5

  Scenario: A span with more attributes and longer values than the limits is capped
    Given an OpenTelemetry config built from:
      """
      {
        "TRACES_SAMPLER": "always_on",
        "SPAN_ATTRIBUTE_COUNT_LIMIT": 2,
        "SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT": 4
      }
      """
    When the tracer provider is built from the config
    And a span is recorded with 5 attributes holding the value "abcdefgh"
    Then the recorded span keeps 2 attributes with the value "abcd"

  Scenario: The standard TLS variables map to shared and per-signal settings
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                                   | value         |
      | OTEL_EXPORTER_OTLP_CERTIFICATE         | /tls/ca.pem   |
      | OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE  | /tls/c.pem    |
      | OTEL_EXPORTER_OTLP_CLIENT_KEY          | /tls/c.key    |
      | OTEL_EXPORTER_OTLP_INSECURE            | false         |
      | OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE | /tls/m-ca.pem |
      | OTEL_EXPORTER_OTLP_LOGS_INSECURE       | TRUE          |
    When the standard environment is applied
    Then the effective setting "OTLP_CERTIFICATE" is "/tls/ca.pem"
    And the effective setting "OTLP_CLIENT_KEY" is "/tls/c.key"
    And the effective setting "OTLP_INSECURE" is false
    And the effective setting "METRICS_CERTIFICATE" is "/tls/m-ca.pem"
    And the effective setting "LOGS_INSECURE" is true
    And the effective setting "TRACES_CERTIFICATE" is ""

  Scenario Outline: A client certificate without a client key is rejected, shared or per signal
    Then building an OpenTelemetry config from the following fails with "OTEL__<prefix>_CLIENT_KEY must be set together":
      """
      {
        "<prefix>_CLIENT_CERTIFICATE": "/tls/c.pem"
      }
      """

    Examples:
      | prefix  |
      | OTLP    |
      | METRICS |

  Scenario: A batch larger than its queue is rejected
    Then building an OpenTelemetry config from the following fails with "OTEL__SPAN_BATCH_MAX_EXPORT_BATCH_SIZE must not exceed":
      """
      {
        "SPAN_BATCH_MAX_QUEUE_SIZE": 10,
        "SPAN_BATCH_MAX_EXPORT_BATCH_SIZE": 20
      }
      """

  Scenario Outline: Lowering only the <signal> queue size shrinks the unset batch size with it
    Given the OpenTelemetry environment variables:
      | name                | value |
      | OTEL__<queue_field> | 100   |
    When the OpenTelemetry configuration is loaded from the environment
    Then the effective setting "<batch_field>" is 100
    And the effective setting "<other_batch_field>" is 512

    Examples:
      | signal | queue_field               | batch_field                      | other_batch_field                |
      | span   | SPAN_BATCH_MAX_QUEUE_SIZE | SPAN_BATCH_MAX_EXPORT_BATCH_SIZE | LOG_BATCH_MAX_EXPORT_BATCH_SIZE  |
      | log    | LOG_BATCH_MAX_QUEUE_SIZE  | LOG_BATCH_MAX_EXPORT_BATCH_SIZE  | SPAN_BATCH_MAX_EXPORT_BATCH_SIZE |

  Scenario: A queue size from the standard environment shrinks the unset batch size too
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                    | value |
      | OTEL_BSP_MAX_QUEUE_SIZE | 100   |
    When the standard environment is applied
    Then the effective setting "SPAN_BATCH_MAX_QUEUE_SIZE" is 100
    And the effective setting "SPAN_BATCH_MAX_EXPORT_BATCH_SIZE" is 100

  Scenario Outline: The <setting> OTLP export is <state> on the wire
    Given an OpenTelemetry config built from:
      """
      {
        "PROTOCOL": "http/protobuf",
        "OTLP_COMPRESSION": "<setting>"
      }
      """
    When the HTTP span exporter of the config sends one span to a local collector
    Then the collector received a valid trace request <state>

    Examples:
      | setting | state        |
      | gzip    | gzip-encoded |
      | none    | unencoded    |

  Scenario: gRPC gzip compression shrinks what crosses the wire
    Given an OpenTelemetry config built from:
      """
      {}
      """
    When the gRPC span exporter of the config sends 200 spans to a local collector with compression "none"
    And the gRPC span exporter of the config sends 200 spans to a local collector with compression "gzip"
    Then the gzip export sent less than 0.7 of the bytes of the uncompressed export

  Scenario: A full default batch of error spans stays under the gRPC message limit
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then a full default batch of spans with 25 attributes and a 4000 character stack trace each encodes to under 4 MiB
    And gzip makes that batch at least 1.5 times smaller
