@needs-starrocks
Feature: SQLAlchemy Atomic Transactions on StarRocks
  Mirrors ArchiPy atomic_transactions_starrocks.feature for @archinest/starrocks (TypeORM on the MySQL protocol), run against a real StarRocks container. The steps are those of the other SQL features. StarRocks primary key tables report no constraint violation, so the error handling scenario raises a logic error and a simulated deadlock, as ArchiPy does.
  Not applicable: the async twins (one asynchronous API); the count over a search with its own limit and the distinct and grouped shapes, because the search returns whole entities and owns paging; the session manager inspection and asyncio import scenarios, which are about Python.
  The tables are created with StarRocks DDL, because TypeORM cannot synchronize them. The driver spans report the system as mysql, because the protocol and the instrumentation are those of MySQL.

  Scenario Outline: Create and retrieve entity in atomic transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a new entity is created in an atomic transaction
    Then the entity should be retrievable

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Handle transaction rollback on exception
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a new entity creation fails within an atomic transaction
    Then no entity should exist in the database
    And the database session should remain usable

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Update entities in atomic transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    And an entity exists in the database
    When the entity is updated within an atomic transaction
    Then the entity properties should reflect the updates

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Support different entity types in atomic transactions
    Given the application database is initialized for <db_type>
    And test entities are defined
    When different types of entities are created in an atomic transaction
    Then all entity types should be retrievable

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Test error handling in atomic transactions
    Given the application database is initialized for <db_type>
    And test entities are defined
    When an error is triggered within an atomic transaction
    Then the appropriate error should be raised
    And the operation should fail with DatabaseDeadlockError
    And the transaction should be rolled back

    Examples:
      | db_type   |
      | starrocks |

  Scenario: StarRocks rejects nested atomic transactions
    Given the application database is initialized for starrocks
    And test entities are defined
    When nested atomic transactions are attempted on StarRocks
    Then a StarRocks transaction limitation error should be raised
    And the database session should remain usable

  Scenario: StarRocks rejects multiple inserts into the same table in one transaction
    Given the application database is initialized for starrocks
    And test entities are defined
    When multiple inserts into the same table are attempted in one StarRocks transaction
    Then a StarRocks transaction limitation error should be raised
    And the database session should remain usable

  Scenario: StarRocks rejects insert after update on the same table in one transaction
    Given the application database is initialized for starrocks
    And test entities are defined
    When an insert after update on the same table is attempted in one StarRocks transaction
    Then a StarRocks transaction limitation error should be raised
    And the database session should remain usable

  @needs-otel-collector
  Scenario Outline: SQLAlchemy queries emit database spans
    Given adapter spans are exported to the collector
    When I run a query through the <db_type> SQLAlchemy adapter
    Then the collector should have a database span for "<system>" containing statement "span_probe"

    Examples:
      | db_type   | system |
      | starrocks | mysql  |

  Scenario Outline: Search returns the total count across pages
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-total"
    When I search page <page> of size 10 for entities with description prefix "search-total"
    Then the search should return <rows> rows and a total of 25
    And the total should be exact

    Examples:
      | db_type   | page | rows |
      | starrocks | 1    | 10   |
      | starrocks | 3    | 5    |
      | starrocks | 4    | 0    |

  Scenario Outline: A first page that is not full skips the count query
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-short"
    When I search page 1 of size 50 for entities with description prefix "search-short"
    Then the search should return 25 rows and a total of 25
    And 0 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: A full page runs one count query
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-full"
    When I search page 1 of size 10 for entities with description prefix "search-full"
    Then the search should return 10 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The total stays exact when it is below the count threshold
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-below"
    When I search page 1 of size 10 for entities with description prefix "search-below" and count threshold 100
    Then the search should return 10 rows and a total of 25
    And the total should be exact

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The total is above the count threshold when there are more rows than the threshold
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-above"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-above" and count threshold 10
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Every page counts when the count cache is disabled
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-nocache"
    When I search page 1 of size 10 for entities with description prefix "search-nocache"
    And I search page 2 of size 10 for entities with description prefix "search-nocache"
    Then the search should return 10 rows and a total of 25
    And 2 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The count cache reuses the total for later pages
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-cache"
    And the search count cache is enabled with a TTL of 60 seconds
    When I search page 1 of size 10 for entities with description prefix "search-cache"
    And I search page 2 of size 10 for entities with description prefix "search-cache"
    And I search page 3 of size 10 for entities with description prefix "search-cache"
    Then the search should return 5 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The count cache counts again after its TTL expires
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-expire"
    And the search count cache is enabled with a TTL of 1 seconds
    When I search page 1 of size 10 for entities with description prefix "search-expire"
    And the cached search total expires
    And I search page 2 of size 10 for entities with description prefix "search-expire"
    Then 2 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The configured count threshold applies when the search sets none
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-config"
    And the search count threshold config is 10
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-config"
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: A total equal to the count threshold is exact
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-edge"
    When I search page 1 of size 10 for entities with description prefix "search-edge" and count threshold 25
    Then the search should return 10 rows and a total of 25
    And the total should be exact
    And 0 EXPLAIN estimates should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: The count cache keeps the totals of different searches apart
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 5 searchable entities exist with description prefix "cache-five"
    And 12 searchable entities exist with description prefix "cache-twelve"
    And the search count cache is enabled with a TTL of 60 seconds
    When I search page 1 of size 3 for entities with description prefix "cache-five"
    And I search page 1 of size 3 for entities with description prefix "cache-twelve"
    Then the search should return 3 rows and a total of 12
    And 2 COUNT queries should have run
    When I search page 2 of size 3 for entities with description prefix "cache-five"
    Then the search should return 2 rows and a total of 5
    And 2 COUNT queries should have run

    Examples:
      | db_type   |
      | starrocks |

  Scenario Outline: Search filters match the expected entities
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities exist with these descriptions: apple,banana,cherry,NULL
    When I filter the descriptions with <operation> and value "<value>"
    Then the filter should match <count> entities

    Examples:
      | db_type   | operation | value  | count |
      | starrocks | EQUAL     | apple  | 1     |
      | starrocks | NOT_EQUAL | apple  | 2     |
      | starrocks | LESS_THAN | banana | 1     |
