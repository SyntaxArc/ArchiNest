Feature: Vault Adapter Tracing
  As a developer
  I want to see the calls the Vault adapter makes
  So that I can follow a request through to Vault

  Mirrors ArchiPy vault_adapter_apm.feature. The adapter opens no spans of its own: the HTTP instrumentation that the OpenTelemetry SDK registers records its requests, so each scenario runs a separate Node process that starts the SDK first and exports over OTLP to a receiver in this process. The attribute is url.full, the stable name of http.url.
  The Elastic APM Server outline comes last.

  @tracing @needs-vault
  Scenario: Vault client spans are exported
    Given adapter spans are exported over OTLP
    And the span probe targets the Vault container
    When an application process writes and reads a secret through the Vault adapter
    Then an HTTP client span with attribute "url.full" containing "/v1/secret/data/app/span-probe" should be exported

  @tracing
  Scenario: Vault adapter HTTP spans carry no token or secret value
    Given adapter spans are exported over OTLP
    And the span probe targets a stand-in Vault server
    When an application process writes and reads a secret through the Vault adapter
    Then an HTTP client span with attribute "url.full" containing "/v1/secret/data/app/span-probe" should be exported
    And no exported span should contain the Vault token or the secret value

  @tracing @needs-vault @needs-apm-server @needs-apm-collector
  Scenario Outline: Vault client spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I call the Vault API through the adapter transport
    Then Elastic APM Server should store a span of type "external" with subtype "http"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
