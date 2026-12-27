Feature: Health probes

  The probes that an orchestrator calls, and the request id that every response carries.

  Scenario: The process is alive
    When I request "/health/live"
    Then the response status is 200

  Scenario: PostgreSQL and Redis are ready
    When I request "/health/ready"
    Then the response status is 200
    And the check "typeorm" is "up"
    And the check "redis" is "up"

  Scenario: A response carries a request id
    When I request "/health/live"
    Then the response has the header "x-request-id"
