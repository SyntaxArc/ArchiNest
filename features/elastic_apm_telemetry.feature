@needs-apm-server @needs-apm-collector
Feature: Elastic APM telemetry
  Mirrors ArchiPy elastic_apm_telemetry.feature. FastAPI is replaced by an HTTP server under the HTTP instrumentation with the stable semantic conventions.

  Scenario Outline: A counter metric reaches Elastic APM Server <route>
    Given OpenTelemetry traces, metrics and logs are exported to Elastic APM Server <route>
    And a sync function decorated with CountCalls named "apm.work.calls"
    When I call the counted sync function
    Then Elastic APM Server should store the metric "apm.work.calls"

    Examples:
      | route                 |
      | directly              |
      | through the collector |

  Scenario Outline: A duration metric reaches Elastic APM Server <route>
    Given OpenTelemetry traces, metrics and logs are exported to Elastic APM Server <route>
    And a sync function decorated with MeasureDuration named "apm.work.duration"
    When I call the measured sync function
    Then Elastic APM Server should store the metric "apm.work.duration"

    Examples:
      | route                 |
      | directly              |
      | through the collector |

  Scenario Outline: A log record reaches Elastic APM Server with its trace id <route>
    Given OpenTelemetry traces, metrics and logs are exported to Elastic APM Server <route>
    When I log "apm-log-probe" inside a traced function
    Then Elastic APM Server should store the log "apm-log-probe" correlated with that trace

    Examples:
      | route                 |
      | directly              |
      | through the collector |

  Scenario Outline: gRPC server metrics reach Elastic APM Server <route>
    Given OpenTelemetry traces, metrics and logs are exported to Elastic APM Server <route>
    When I call an instrumented gRPC TestMethod
    Then Elastic APM Server should store the metric "rpc.server.call.duration"

    Examples:
      | route                 |
      | directly              |
      | through the collector |

  Scenario Outline: Nest server metrics reach Elastic APM Server <route>
    Given OpenTelemetry traces, metrics and logs are exported to Elastic APM Server <route>
    When I create an instrumented Nest app and GET "/otel-ping"
    Then Elastic APM Server should store the metric "http.server.request.duration"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
