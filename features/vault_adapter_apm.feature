@needs-vault @needs-apm-server @needs-apm-collector
Feature: Vault Adapter with Elastic APM
  Mirrors ArchiPy vault_adapter_apm.feature.

  Scenario Outline: Vault client spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I call the Vault API through the adapter transport
    Then Elastic APM Server should store a span of type "external" with subtype "http"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
