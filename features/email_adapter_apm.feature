@needs-mailpit @needs-apm-server @needs-apm-collector
Feature: Email adapter with Elastic APM
  Mirrors ArchiPy email_adapter_apm.feature. The Mailpit API is called with fetch in place of httpx2.

  Scenario Outline: fetch client spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I call the Mailpit API with fetch
    Then Elastic APM Server should store a span of type "external" with subtype "http"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
