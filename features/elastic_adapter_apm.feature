@needs-elasticsearch @needs-apm-server @needs-apm-collector
Feature: Elasticsearch Operations Testing with Elastic APM
  Mirrors ArchiPy elastic_adapter_apm.feature. The span type is db rather than external, because the JavaScript client sets db.system on its spans.

  Scenario Outline: Elasticsearch adapter spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I index and search a document through the Elasticsearch adapter
    Then Elastic APM Server should store a "db" span named "index"
    And Elastic APM Server should store a "db" span named "search"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
