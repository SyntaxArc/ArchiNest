Feature: OpenTelemetry resources and OTLP targets
  As an operator
  I want the service identity and export targets resolved from the OpenTelemetry settings
  So that telemetry reaches the right backend with the right identity

  Mirrors the resource and exporter configuration scenarios of ArchiPy otel_configuration.feature.
  ArchiNest resolves an OTLP target per signal from the signal endpoint, a Sentry DSN, an APM server or the shared endpoint, in that order.
  Sentry receives traces and logs only; the metrics signal has no target when only a DSN is set.
  ArchiPy gRPC and FastAPI propagation scenarios are not ported because ArchiNest propagation is covered by otel.feature.

  Scenario: The resource carries the service identity and the detected attributes
    Given an OpenTelemetry config built from:
      """
      {
        "SERVICE_NAME": "orders",
        "SERVICE_VERSION": "1.2.3",
        "ENVIRONMENT": "staging",
        "RESOURCE_ATTRIBUTES": ["team=core"]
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
        "RESOURCE_ATTRIBUTES": ["host.name=override-host"]
      }
      """
    When the resource is created from the config
    Then the resource attribute "host.name" is "override-host"

  Scenario: The service identity falls back to the app section
    Given an OpenTelemetry config built from:
      """
      {}
      """
    And an app section named "billing" at version "4.5.6" in "production"
    When the resource is created from the config
    Then the resource attribute "service.name" is "billing"
    And the resource attribute "service.version" is "4.5.6"
    And the resource attribute "deployment.environment.name" is "production"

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
      | signal  | source          | protocol      | url                                             | config                                                                                           |
      | traces  | otlp-endpoint   | grpc          | http://localhost:4317                           | {}                                                                                               |
      | traces  | otlp-endpoint   | http/protobuf | http://collector:4318/v1/traces                 | {"PROTOCOL": "http/protobuf", "OTLP_ENDPOINT": "http://collector:4318/"}                       |
      | metrics | otlp-endpoint   | http/json     | http://collector:4318/v1/metrics                | {"PROTOCOL": "http/json", "OTLP_ENDPOINT": "http://collector:4318"}                            |
      | logs    | signal-endpoint | grpc          | http://logs:4317                                | {"LOGS_ENDPOINT": "http://logs:4317"}                                                          |
      | traces  | sentry          | http/protobuf | https://o1.ingest.sentry.io/api/42/integration/otlp/v1/traces | {"SENTRY_DSN": "https://abc@o1.ingest.sentry.io/42"}                                       |
      | traces  | apm             | grpc          | http://apm:8200                                 | {"APM_SERVER_URL": "http://apm:8200"}                                                          |
      | logs    | apm             | http/protobuf | http://apm:8200/v1/logs                         | {"APM_SERVER_URL": "http://apm:8200", "PROTOCOL": "http/protobuf"}                             |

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
        "OTLP_HEADERS": ["x-team=core"]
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
      | kind   | field            | header         |
      | bearer | APM_SECRET_TOKEN | Bearer s3cret  |
      | api key| APM_API_KEY      | ApiKey s3cret  |

  Scenario: A malformed Sentry DSN is refused when resolving the target
    Given an OpenTelemetry config built from:
      """
      {
        "SENTRY_DSN": "https://o1.ingest.sentry.io/42"
      }
      """
    When the OTLP target of the traces signal is resolved
    Then the operation should fail with TypeError
