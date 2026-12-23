@needs-starrocks @needs-apm-server @needs-apm-collector
Feature: SQLAlchemy Atomic Transactions with Elastic APM on StarRocks
  Mirrors ArchiPy atomic_transactions_apm_starrocks.feature. The subtype is mysql, not ArchiPy's starrocks, because StarRocks is reached through the mysql2 driver and its instrumentation.

  Scenario Outline: SQLAlchemy adapter spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    When I run a query through the <db_type> SQLAlchemy adapter
    Then Elastic APM Server should store a span of type "db" with subtype "<system>"

    Examples:
      | route                 | db_type   | system |
      | directly              | starrocks | mysql  |
      | through the collector | starrocks | mysql  |
