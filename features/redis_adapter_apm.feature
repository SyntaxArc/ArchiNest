@redis @redis-observability @redis-apm @needs-redis @needs-apm-server @needs-apm-collector
Feature: Redis Testing with Elastic APM
  Mirrors ArchiPy redis_adapter_apm.feature. ArchiPy sync and async outlines are one outline here.

  Scenario Outline: Redis adapter spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I set and get a key through the Redis adapter
    Then Elastic APM Server should store a span of type "db" with subtype "redis"

    Examples:
      | route                 |
      | directly              |
      | through the collector |
