Feature: OpenTelemetry configuration
  As an operator
  I want the OpenTelemetry settings to be validated and resolved
  So that sampling, endpoints, resources and propagation follow my configuration

  Mirrors ArchiPy otel_configuration.feature. The FastAPI and gRPC propagation scenarios are replaced by scenarios that send traceparent and B3 headers to a Nest route. Not applicable from ArchiPy: span batch settings and queue sizes (5 scenarios, ArchiNest sets no batch options), span and attribute limits (2), per-signal OTLP headers (2), the TLS options of the standard variables and the gRPC channel credentials (5), gzip and message size on the wire (3), the gRPC and async gRPC propagation scenarios (4), the b3 install hint (the propagator is a dependency), swapped-in runtimes (3) and the Pushgateway grouping key (no push exporter).

  Mirrors ArchiPy otel_configuration.feature for the OtelConfigSection in core and the pure configuration helpers in the observability package.
  ArchiNest validates and resolves the settings without building a tracer provider, so the scenarios check the validated config, the OTLP target and the resource instead of sampler descriptions and batch processors.
  ArchiNest has no batch queue, TLS file, per-signal header or span limit settings, so those ArchiPy scenarios are not ported.
  Duration histogram buckets must be non-negative numbers; ArchiNest does not require them to be sorted or positive.
  The standard OTEL environment variables are read only when USE_STANDARD_ENV is true, and an explicitly set field wins over the variable.
  Resource and OTLP target resolution live in otel_resources_targets.feature, and wire level behaviour against a collector is covered by otel.feature.

  Scenario Outline: The configured sampler is accepted
    Given an OpenTelemetry config built from:
      """
      {
        "TRACES_SAMPLER": "<sampler>",
        "TRACES_SAMPLE_RATIO": 0.25
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config is valid

    Examples:
      | sampler                  |
      | always_on                |
      | always_off               |
      | traceidratio             |
      | parentbased_always_on    |
      | parentbased_always_off   |
      | parentbased_traceidratio |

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
    Then the effective setting "TRACES_SAMPLER" is "parentbased_traceidratio"
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.1
    And the effective setting "IS_ENABLED" is false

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

  Scenario: Exporters do not compress by default
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then the effective setting "OTLP_COMPRESSION" is "none"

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
      | protocol      | outcome |
      | grpc          | valid   |
      | http/protobuf | valid   |
      | http/json     | valid   |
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
      | propagators                | outcome |
      | ["tracecontext", "baggage"] | valid   |
      | ["b3"]                     | valid   |
      | ["b3multi"]                | valid   |
      | ["none"]                   | valid   |
      | ["tracecontext", "zipkin"] | invalid |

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
      | name     | outcome |
      | http     | valid   |
      | nestjs   | valid   |
      | pg       | valid   |
      | ioredis  | valid   |
      | redis    | valid   |
      | undici   | valid   |
      | typeorm  | valid   |
      | prisma   | valid   |
      | kafka    | invalid |

  Scenario: The duration histogram buckets come from the configuration
    Given the OpenTelemetry environment variables:
      | name                              | value        |
      | OTEL__METRICS_DURATION_BUCKETS_S  | 0.1, 1, 10   |
    When the OpenTelemetry configuration is loaded from the environment
    Then the effective setting "METRICS_DURATION_BUCKETS_S" is ["0.1", "1", "10"]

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
      | buckets          | outcome |
      | ["0.1", "1"]     | valid   |
      | ["0", "1"]       | valid   |
      | ["abc"]          | invalid |
      | ["-1"]           | invalid |

  Scenario: The settings load from SECTION__FIELD environment variables
    Given the OpenTelemetry environment variables:
      | name                      | value                 |
      | OTEL__IS_ENABLED          | true                  |
      | OTEL__SERVICE_NAME        | orders                |
      | OTEL__PROTOCOL            | http/protobuf         |
      | OTEL__OTLP_ENDPOINT       | http://collector:4318 |
      | OTEL__OTLP_HEADERS        | x-team=core, x-env=prod |
      | OTEL__TRACES_SAMPLE_RATIO | 0.5                   |
      | OTEL__METRICS_ENABLED     | false                 |
      | OTEL__INSTRUMENTATIONS    | http,pg               |
    When the OpenTelemetry configuration is loaded from the environment
    Then the effective setting "IS_ENABLED" is true
    And the effective setting "SERVICE_NAME" is "orders"
    And the effective setting "PROTOCOL" is "http/protobuf"
    And the effective setting "OTLP_HEADERS" is ["x-team=core", "x-env=prod"]
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.5
    And the effective setting "METRICS_ENABLED" is false
    And the effective setting "INSTRUMENTATIONS" is ["http", "pg"]

  Scenario: Invalid environment values are all reported when the configuration loads
    Given the OpenTelemetry environment variables:
      | name                      | value             |
      | OTEL__PROTOCOL            | carrier-pigeon    |
      | OTEL__TRACES_SAMPLE_RATIO | 1.5               |
      | OTEL__OTLP_ENDPOINT       | localhost:4317    |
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

  Scenario: The Sentry DSN, header pairs, excluded URL patterns and numeric bounds are validated
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "not-a-dsn",
        "OTLP_HEADERS": ["broken"],
        "RESOURCE_ATTRIBUTES": ["=x"],
        "EXCLUDED_URLS": ["("],
        "OTLP_TIMEOUT_MS": 0,
        "METRIC_EXPORT_INTERVAL_MS": 0,
        "METRICS_PULL_PORT": 70000
      }
      """
    When the OpenTelemetry config is validated
    Then the OpenTelemetry config has the issue "OTEL__SENTRY_DSN must look like https://<key>@<host>/<project>"
    And the OpenTelemetry config has the issue "OTEL__OTLP_HEADERS entries must look like key=value"
    And the OpenTelemetry config has the issue "OTEL__RESOURCE_ATTRIBUTES entries must look like key=value"
    And the OpenTelemetry config has the issue "OTEL__EXCLUDED_URLS entries must be valid regular expressions"
    And the OpenTelemetry config has the issue "OTEL__OTLP_TIMEOUT_MS must be a positive integer"
    And the OpenTelemetry config has the issue "OTEL__METRIC_EXPORT_INTERVAL_MS must be a positive integer"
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
      | dsn                                  | outcome |
      | https://abc@o1.ingest.sentry.io/42   | valid   |
      | http://abc@localhost:9000/1          | valid   |
      | https://o1.ingest.sentry.io/42       | invalid |
      | https://abc@o1.ingest.sentry.io      | invalid |
      | ftp://abc@host/1                     | invalid |
      | nonsense                             | invalid |

  Scenario: Sensitive field names are redacted by default
    Given an OpenTelemetry config built from:
      """
      {}
      """
    Then the effective setting "REDACT_CENSOR" is "***"
    And the default redact fields include "password", "authorization", "api_key" and "private_key"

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
      | OTEL_EXPORTER_OTLP_TIMEOUT     | 3                     |
      | OTEL_EXPORTER_OTLP_COMPRESSION | gzip                  |
      | OTEL_TRACES_SAMPLER            | traceidratio          |
      | OTEL_TRACES_SAMPLER_ARG        | 0.5                   |
      | OTEL_PROPAGATORS               | tracecontext          |
      | OTEL_METRIC_EXPORT_INTERVAL    | 15000                 |
      | OTEL_SERVICE_NAME              | env-service           |
    When the standard environment is applied
    Then the effective setting "OTLP_ENDPOINT" is "http://collector:4318"
    And the effective setting "PROTOCOL" is "http/protobuf"
    And the effective setting "OTLP_HEADERS" is ["a=b", "c=d"]
    And the effective setting "OTLP_TIMEOUT_MS" is 3
    And the effective setting "OTLP_COMPRESSION" is "gzip"
    And the effective setting "TRACES_SAMPLER" is "traceidratio"
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.5
    And the effective setting "PROPAGATORS" is ["tracecontext"]
    And the effective setting "METRIC_EXPORT_INTERVAL_MS" is 15000
    And the effective setting "SERVICE_NAME" is "env-service"

  Scenario: Per-signal endpoints and resource attributes come from the standard variables
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true
      }
      """
    And the standard OTEL environment:
      | name                                | value                   |
      | OTEL_EXPORTER_OTLP_TRACES_ENDPOINT  | http://traces:4318      |
      | OTEL_EXPORTER_OTLP_METRICS_ENDPOINT | http://metrics:4318     |
      | OTEL_EXPORTER_OTLP_LOGS_ENDPOINT    | http://logs:4318        |
      | OTEL_RESOURCE_ATTRIBUTES            | team=core,tier=backend  |
    When the standard environment is applied
    Then the effective setting "TRACES_ENDPOINT" is "http://traces:4318"
    And the effective setting "METRICS_ENDPOINT" is "http://metrics:4318"
    And the effective setting "LOGS_ENDPOINT" is "http://logs:4318"
    And the effective setting "RESOURCE_ATTRIBUTES" is ["team=core", "tier=backend"]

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
      | OTEL_EXPORTER_OTLP_TIMEOUT     | many          |
      | OTEL_TRACES_SAMPLER_ARG        | 7             |
      | OTEL_METRIC_EXPORT_INTERVAL    | 750           |
    When the standard environment is applied
    Then the effective setting "OTLP_COMPRESSION" is "none"
    And the effective setting "TRACES_SAMPLER" is "parentbased_traceidratio"
    And the effective setting "OTLP_TIMEOUT_MS" is 10000
    And the effective setting "TRACES_SAMPLE_RATIO" is 0.1
    And the effective setting "METRIC_EXPORT_INTERVAL_MS" is 750

  Scenario: An explicitly set field wins over the standard variable
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true,
        "SERVICE_NAME": "explicit",
        "OTLP_ENDPOINT": "http://explicit:4317"
      }
      """
    And the standard OTEL environment:
      | name                        | value                 |
      | OTEL_SERVICE_NAME           | from-env              |
      | OTEL_EXPORTER_OTLP_ENDPOINT | http://collector:4318 |
    When the standard environment is applied
    Then the effective setting "SERVICE_NAME" is "explicit"
    And the effective setting "OTLP_ENDPOINT" is "http://explicit:4317"

  Scenario Outline: OTEL_SDK_DISABLED set to <value> leaves the enabled flag at <enabled>
    Given an OpenTelemetry config built from:
      """
      {
        "USE_STANDARD_ENV": true,
        "IS_ENABLED": true
      }
      """
    And the standard OTEL environment:
      | name              | value   |
      | OTEL_SDK_DISABLED | <value> |
    When the standard environment is applied
    Then the effective setting "IS_ENABLED" is <enabled>

    Examples:
      | value | enabled |
      | true  | false   |
      | TRUE  | false   |
      | false | true    |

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
