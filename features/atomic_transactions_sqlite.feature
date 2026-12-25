Feature: SQLAlchemy Atomic Transactions on SQLite
  Mirrors ArchiPy atomic_transactions_sqlite.feature for @archinest/sqlite, run in process on node:sqlite with an in-memory database, so it needs no Docker, except for the span scenario, which exports to an OpenTelemetry collector. The steps are those of the other SQL features.
  Not applicable: the async twins (one asynchronous API); the async count cache variants for the same reason; the count over a search with its own limit and the distinct and grouped shapes, because the search returns whole entities and owns paging; the unmapped sort column and non-list value outlines, which the invalid search outline covers; the session manager inspection, asyncio import, driver name, cancellation and session registry scenarios, which are about Python; and the driver error code table, which the error mapper specs cover.
  A filter value of NULL is the literal text in the operator table; a null value is ignored, as in ArchiPy. Without a sort, results are newest first. The count above the threshold is exact, because SQLite has no planner estimate. Scenarios beyond ArchiPy cover propagation, search, soft deletion, immutable fields, error mapping and module wiring. Requires-new propagation is left out, because SQLite has one connection, and so is the malformed UUID scenario, because SQLite has no UUID type and finds nothing.

  Scenario Outline: Create and retrieve entity in atomic transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a new entity is created in an atomic transaction
    Then the entity should be retrievable

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Handle transaction rollback on exception
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a new entity creation fails within an atomic transaction
    Then no entity should exist in the database
    And the database session should remain usable

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A failed nested atomic transaction rolls back the outer transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When nested atomic transactions are executed
    Then the outer transaction should be rolled back

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A caught nested failure still rolls back the whole transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a nested atomic call fails and the outer call catches the error
    Then the error of the nested call should be raised
    And no entity should exist in the database

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: The savepoint option keeps the outer transaction after a caught nested failure
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a savepoint option call fails inside an atomic transaction and is caught
    Then the savepoint transaction should commit the outer write and discard the failed inner one

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Another isolation level inside an open transaction is rejected
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a serializable atomic call is made inside a transaction
    Then the operation should fail with DatabaseTransactionError
    And no entity should exist in the database

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Concurrent transactions do not share their writes
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a failing and a succeeding atomic transaction run at the same time
    Then only the succeeding entity should be stored

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Results are newest first when no sort is given
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities are created one after another with descriptions first,second,third
    When I search the descriptions without a sort
    Then the sorted descriptions should be "third,second,first"

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A nested atomic call commits together with its outer call
    Given the application database is initialized for <db_type>
    And test entities are defined
    When nested atomic transactions are executed successfully
    Then both entities should be committed
    And the outer call should have reported an active transaction

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Savepoints keep the outer transaction after a caught nested failure
    Given the application database is initialized for <db_type>
    And test entities are defined
    When nested atomic transactions run with savepoints and one inner fails
    Then the savepoint transaction should commit the outer write and discard the failed inner one

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Multilevel savepoints roll back only the failing level
    Given the application database is initialized for <db_type>
    And test entities are defined
    When multilevel savepoint transactions are executed
    Then the outer transaction should commit the surviving savepoint level

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A default nested failure inside a savepoint rolls back the transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a savepoint wraps a nested default atomic failure
    Then the mixed-mode transaction should be rolled back

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Update entities in atomic transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    And an entity exists in the database
    When the entity is updated within an atomic transaction
    Then the entity properties should reflect the updates

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Create entities with relationships in atomic transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When an entity with relationships is created in an atomic transaction
    Then the entity and its relationships should be retrievable

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Support different entity types in atomic transactions
    Given the application database is initialized for <db_type>
    And test entities are defined
    When different types of entities are created in an atomic transaction
    Then all entity types should be retrievable

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Test error handling in atomic transactions
    Given the application database is initialized for <db_type>
    And test entities are defined
    When an error is triggered within an atomic transaction
    Then the appropriate error should be raised
    And the operation should fail with DatabaseConstraintError
    And the error code should be "DATABASE_CONSTRAINT_ERROR"
    And the error status should be 409
    And the transaction should be rolled back

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Verify session consistency across multiple atomic blocks
    Given the application database is initialized for <db_type>
    And test entities are defined
    When operations are performed across multiple atomic blocks
    Then session should maintain consistency across atomic blocks
    And both entities should be committed
    And no transaction should be reported between the blocks

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Search returns the total count across pages
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-total"
    When I search page <page> of size 10 for entities with description prefix "search-total"
    Then the search should return <rows> rows and a total of 25
    And the total should be exact

    Examples:
      | db_type | page | rows |
      | sqlite  | 1    | 10   |
      | sqlite  | 3    | 5    |
      | sqlite  | 4    | 0    |

  Scenario Outline: A first page that is not full skips the count query
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-short"
    When I search page 1 of size 50 for entities with description prefix "search-short"
    Then the search should return 25 rows and a total of 25
    And 0 COUNT queries should have run

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A full page runs one count query
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-full"
    When I search page 1 of size 10 for entities with description prefix "search-full"
    Then the search should return 10 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: The total stays exact when it is below the count threshold
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-below"
    When I search page 1 of size 10 for entities with description prefix "search-below" and count threshold 100
    Then the search should return 10 rows and a total of 25
    And the total should be exact

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: The total is above the count threshold when there are more rows than the threshold
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-above"
    When I search page 1 of size 10 for entities with description prefix "search-above" and count threshold 10
    Then the search should return 10 rows and a total of at least 11

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Every page counts when the count cache is disabled
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-nocache"
    When I search page 1 of size 10 for entities with description prefix "search-nocache"
    And I search page 2 of size 10 for entities with description prefix "search-nocache"
    Then the search should return 10 rows and a total of 25
    And 2 COUNT queries should have run

    Examples:
      | db_type |
      | sqlite  |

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
      | db_type |
      | sqlite  |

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
      | db_type |
      | sqlite  |

  Scenario Outline: The configured count threshold applies when the search sets none
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-config"
    And the search count threshold config is 10
    When I search page 1 of size 10 for entities with description prefix "search-config"
    Then the search should return 10 rows and a total of at least 11

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A total equal to the count threshold is exact
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-edge"
    When I search page 1 of size 10 for entities with description prefix "search-edge" and count threshold 25
    Then the search should return 10 rows and a total of 25
    And the total should be exact
    And 0 EXPLAIN estimates should have run

    Examples:
      | db_type |
      | sqlite  |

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
      | db_type |
      | sqlite  |

  Scenario Outline: Search filters match the expected entities
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities exist with these descriptions: apple,banana,cherry,NULL
    When I filter the descriptions with <operation> and value "<value>"
    Then the filter should match <count> entities

    Examples:
      | db_type | operation             | value        | count |
      | sqlite  | EQUAL                 | apple        | 1     |
      | sqlite  | NOT_EQUAL             | apple        | 2     |
      | sqlite  | LESS_THAN             | banana       | 1     |
      | sqlite  | GREATER_THAN_OR_EQUAL | banana       | 2     |
      | sqlite  | LIKE                  | an           | 1     |
      | sqlite  | ILIKE                 | AN           | 1     |
      | sqlite  | STARTS_WITH           | ch           | 1     |
      | sqlite  | ENDS_WITH             | ana          | 1     |
      | sqlite  | IS_NULL               | NULL         | 1     |
      | sqlite  | IS_NOT_NULL           | x            | 3     |
      | sqlite  | IN_LIST               | apple,cherry | 2     |
      | sqlite  | NOT_IN_LIST           | apple        | 2     |
      | sqlite  | LIKE                  | %            | 0     |
      | sqlite  | ILIKE                 | _            | 0     |
      | sqlite  | STARTS_WITH           | %            | 0     |
      | sqlite  | ENDS_WITH             | _            | 0     |
      | sqlite  | CONTAINS              | %            | 0     |

  Scenario Outline: Entities are fetched by UUID through the adapter
    Given the application database is initialized for <db_type>
    And test entities are defined
    When <count> entities are created through the adapter
    Then every created entity should be fetched by UUID through the adapter

    Examples:
      | db_type | count |
      | sqlite  | 1     |
      | sqlite  | 3     |

  Scenario Outline: An unknown UUID returns no entity through the adapter
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a random UUID is fetched through the adapter
    Then no entity should be returned

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Entities deleted through the adapter by <method> are gone
    Given the application database is initialized for <db_type>
    And test entities are defined
    When 3 entities are created through the adapter
    And the created entities are deleted through the adapter by <method>
    Then no created entity should be fetched by UUID through the adapter

    Examples:
      | db_type | method |
      | sqlite  | delete |
      | sqlite  | bulk   |

  Scenario Outline: A failing <statement_kind> through the adapter raises a database query error
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a statement on a missing table is run as <statement_kind> through the adapter
    Then a DatabaseQueryError should be raised
    And the error code should be "DATABASE_QUERY_ERROR"
    And the adapter should remain usable

    Examples:
      | db_type | statement_kind |
      | sqlite  | execute        |
      | sqlite  | scalars        |

  Scenario Outline: The <kind> driver applies the busy timeout from the configuration
    When I read busy_timeout from a <kind> sqlite connection configured with TIMEOUT <value>
    Then the session setting should be <expected>

    Examples: Busy timeout
      | kind    | value | expected |
      | typeorm | 2.5   | 2500     |

  Scenario Outline: Mandatory propagation requires an open transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a mandatory atomic call is made without a transaction
    Then the operation should fail with TransactionNotActiveError
    And no entity should exist in the database

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Never propagation rejects an open transaction
    Given the application database is initialized for <db_type>
    And test entities are defined
    When a never atomic call is made inside a transaction
    Then the operation should fail with TransactionAlreadyActiveError
    And no entity should exist in the database

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: The atomic marker is cleared once the outermost block exits
    Given the application database is initialized for <db_type>
    When a nested atomic block succeeds on <db_type>
    Then the atomic marker should be set in both blocks and cleared only after the outermost one

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A filter with a null value is ignored
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities exist with these descriptions: apple,banana,NULL
    When I filter the descriptions with EQUAL and a null value
    Then the filter should match 3 entities

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Sorting orders the matching entities
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities exist with these descriptions: banana,apple,cherry
    When I sort the descriptions <order>
    Then the sorted descriptions should be "<expected>"

    Examples:
      | db_type | order      | expected            |
      | sqlite  | ASCENDING  | apple,banana,cherry |
      | sqlite  | DESCENDING | cherry,banana,apple |

  Scenario Outline: Several sort keys break ties in order
    Given the application database is initialized for <db_type>
    And test entities are defined
    And entities exist with these descriptions: same,same,same,other
    When I sort by description ascending and then rank descending
    Then the sorted ranks should be "3,2,1,0"

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Filter, sort and pagination combine with an exact total
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 45 searchable entities exist with description prefix "combined"
    When I search ranks below 15 sorted descending on page 2 of size 5
    Then the ranks should be "9,8,7,6,5" with a total of 15

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Pages are stable when no sort is given
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "stable"
    When I read 3 pages of size 10 without a sort
    Then the pages should be disjoint and ordered by uuid

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: Invalid searches are rejected with <error>
    Given the application database is initialized for <db_type>
    And test entities are defined
    When I run a search with <problem>
    Then the operation should fail with <error>

    Examples:
      | db_type | problem                      | error                |
      | sqlite  | an unknown field             | InvalidArgumentError |
      | sqlite  | an unknown sort              | InvalidArgumentError |
      | sqlite  | page zero                    | InvalidArgumentError |
      | sqlite  | a deep page                  | OutOfRangeError      |
      | sqlite  | a list filter without a list | InvalidArgumentError |

  Scenario Outline: A search input DTO drives the search
    Given the application database is initialized for <db_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "dto"
    When the search input DTO with page "2" and page size "5" is validated and searched
    Then the search should return 5 rows and a total of 25

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: An invalid search input DTO is rejected before any query
    Given the application database is initialized for <db_type>
    And test entities are defined
    When the search input DTO with page "0" and page size "5" is validated
    Then the operation should fail with InvalidArgumentError

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: A search over a join counts the distinct rows
    Given the application database is initialized for <db_type>
    And test entities are defined
    And an author with posts titled "x,y,z" exists
    When I search the posts of that author through a query builder with a page size of 2
    Then the posts should be "x,y" with a total of 3

    Examples:
      | db_type |
      | sqlite  |

  Scenario Outline: The <db_type> module is wired through <style>
    Given the application database is initialized for <db_type> through <style>
    And test entities are defined
    Then the module providers should be exposed
    When a new entity is created in an atomic transaction
    Then the entity should be retrievable

    Examples:
      | db_type | style        |
      | sqlite  | forRoot      |
      | sqlite  | forRootAsync |

  Scenario: Driver errors from raw repository use are mapped by the runner
    Given the application database is initialized for sqlite
    And test entities are defined
    When a duplicate entity is saved through the raw repository within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error should keep the driver error as its cause

  Scenario: The update time moves when an entity is updated
    Given the application database is initialized for sqlite
    And test entities are defined
    And an entity exists in the database
    When the entity is updated within an atomic transaction
    Then the entity update time should have moved

  Scenario: Soft deleted entities are hidden and can be restored
    Given the application database is initialized for sqlite
    And test entities are defined
    When 1 entities are created through the adapter
    And the created entity is soft deleted twice
    Then the first soft delete should report success and the second failure
    And the entity should be hidden but available with deleted rows
    When the created entity is restored
    Then the entity should be visible again

  Scenario Outline: Changes to the immutable field <field> are rejected
    Given the application database is initialized for <db_type>
    And test entities are defined
    And an entity exists in the database with rank 3
    When the immutable field "<field>" of the entity is changed
    Then the operation should fail with InvalidArgumentError
    And the entity should have rank 3

    Examples:
      | db_type | field     |
      | sqlite  | uuid      |
      | sqlite  | createdAt |
      | sqlite  | updatedAt |
      | sqlite  | deletedAt |

  Scenario: A statement with parameters returns rows
    Given the application database is initialized for sqlite
    And test entities are defined
    And an entity exists in the database with rank 5
    When the entity is selected by its email with a parameterised statement
    Then the statement should return the rank 5

  Scenario: Constraint failures are mapped to domain errors
    Given the application database is initialized for sqlite
    And test entities are defined
    When the constraint failures of the adapter are provoked
    Then the duplicate should be a DatabaseConstraintError
    And the restricted delete should be a DatabaseConstraintError
    And the missing value should be a DatabaseIntegrityError

  Scenario: The health check reports the database as up
    Given the application database is initialized for sqlite
    And test entities are defined
    When the health check runs with the key "postgres"
    Then the health result should be up under the key "postgres"

  Scenario Outline: No transaction is reported outside a decorated method
    Given the application database is initialized for <db_type>
    And test entities are defined
    Then no transaction should be reported outside an atomic block

    Examples:
      | db_type |
      | sqlite  |

  Scenario: Savepoints are rejected for StarRocks
    When a savepoint atomic decorator is requested for StarRocks
    Then an invalid argument error should name "savepoint"

  @needs-otel-collector
  Scenario Outline: SQLAlchemy queries emit database spans
    Given adapter spans are exported to the collector
    When I run a query through the <db_type> SQLAlchemy adapter
    Then the collector should have a database span for "<system>" containing statement "span_probe"

    Examples:
      | db_type | system |
      | sqlite  | sqlite |
