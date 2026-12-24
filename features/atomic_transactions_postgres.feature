@needs-postgres
Feature: Atomic Transactions on PostgreSQL
  Mirrors ArchiPy atomic_transactions_postgres.feature for the two PostgreSQL drivers of ArchiNest, @archinest/postgres-prisma and @archinest/postgres-typeorm, run against a real PostgreSQL container. The adapter_type column of every Scenario Outline selects the driver; the same scenario runs once per driver in the way the ArchiPy Redis scenarios run once per mock and container adapter.
  The search scenarios of ArchiPy run through searchPrisma for the Prisma driver and TypeOrmAdapter.search for the TypeORM driver. The final Rule runs the same search semantics over plain rows through searchInMemory, matchesFilter and sortRows from core, with no database.
  Differences from ArchiPy: there are no separate async scenarios because every ArchiNest operation is asynchronous, nothing is rolled back by a session manager but by the @Transactional() decorator and TransactionRunner, and the atomic marker is observed through the isInTransaction flag of the adapter. Filter operations carry ArchiNest names, text operations escape LIKE wildcards, and a missing sort orders newest first with uuid as the tie breaker, and by uuid alone for a model without createdAt. A filter with a null value is ignored, CONTAINS is case-sensitive and ILIKE is not. A nested failure that is caught still rolls the whole transaction back unless the nested call uses a savepoint.
  ArchiPy fetches entities through adapter methods named by sync and async mode; ArchiNest has one adapter, so those scenarios run once. ArchiPy raises a database query error for a failing statement; ArchiNest maps driver failures through mapTypeOrmError and mapPrismaError to the DatabaseError family.
  ArchiPy sqlalchemy_multiple_databases.feature has its own feature file. The TLS mode prefer of ArchiPy has no counterpart because node-postgres has no fallback to an unencrypted connection, and there is no prepared statement threshold setting.
  The Prisma driver estimates above the count threshold only when the caller gives searchPrisma an estimate, because Prisma does not expose the SQL of a model query, so the estimate scenarios apply only to the TypeORM driver. The Prisma driver has no adapter that fetches or deletes entities by UUID, so those scenarios run only for the TypeORM driver; it takes its TLS mode and session settings from buildPostgresPoolConfig.
  Not applicable from atomic_transactions_postgres.feature: the async twins (one asynchronous API); the SQLAlchemy session manager inspection and asyncio extension unit scenarios; the async count cache scenarios (one asynchronous API); the search output DTO scenario, because the result carries only the totalCountEstimated flag; searches of select distinct and grouped shapes and a search with its own limit, because the search returns whole entities and owns paging; the prefer TLS mode, because the section offers disable, require, verify-ca and verify-full; and prepare threshold and disabled prepared statement settings. ArchiPy create multiple entities and complex relationships scenarios map to the nested commit and the posts scenarios.
  Scenarios beyond ArchiPy cover the propagation modes of TransactionRunner, the Nest module wiring, the Prisma and TypeORM error mapping, soft deletion, immutable field protection, the health check, migrations and the module options.

  Scenario Outline: Create and retrieve entity in atomic transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a new entity is created in an atomic transaction
    Then the entity should be retrievable

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Handle transaction rollback on exception
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a new entity creation fails within an atomic transaction
    Then no entity should exist in the database
    And the database session should remain usable

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A failed nested atomic transaction rolls back the outer transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When nested atomic transactions are executed
    Then the outer transaction should be rolled back

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A caught nested failure still rolls back the whole transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a nested atomic call fails and the outer call catches the error
    Then the error of the nested call should be raised
    And no entity should exist in the database

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The savepoint option keeps the outer transaction after a caught nested failure
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a savepoint option call fails inside an atomic transaction and is caught
    Then the savepoint transaction should commit the outer write and discard the failed inner one

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Another isolation level inside an open transaction is rejected
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a serializable atomic call is made inside a transaction
    Then the operation should fail with DatabaseTransactionError
    And no entity should exist in the database

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Concurrent transactions do not share their writes
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a failing and a succeeding atomic transaction run at the same time
    Then only the succeeding entity should be stored

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Results are newest first when no sort is given
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities are created one after another with descriptions first,second,third
    When I search the descriptions without a sort
    Then the sorted descriptions should be "third,second,first"

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A nested atomic call commits together with its outer call
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When nested atomic transactions are executed successfully
    Then both entities should be committed
    And the outer call should have reported an active transaction

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A nested atomic call joins the database transaction of its outer call
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When the transaction ids of an outer and a nested atomic call are read
    Then the transaction ids should be the same

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A requires-new call opens its own database transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When the transaction ids of an outer and a requires-new atomic call are read
    Then the transaction ids should differ

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: An independent inner transaction survives the rollback of the outer one
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When an outer transaction with a requires-new inner call fails
    Then only the independent entity should exist

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Savepoints keep the outer transaction after a caught nested failure
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When nested atomic transactions run with savepoints and one inner fails
    Then the savepoint transaction should commit the outer write and discard the failed inner one

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Multilevel savepoints roll back only the failing level
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When multilevel savepoint transactions are executed
    Then the outer transaction should commit the surviving savepoint level

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A default nested failure inside a savepoint rolls back the transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a savepoint wraps a nested default atomic failure
    Then the mixed-mode transaction should be rolled back

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Mandatory propagation requires an open transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a mandatory atomic call is made without a transaction
    Then the operation should fail with TransactionNotActiveError
    And no entity should exist in the database

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Never propagation rejects an open transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a never atomic call is made inside a transaction
    Then the operation should fail with TransactionAlreadyActiveError
    And no entity should exist in the database

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Update entities in atomic transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And an entity exists in the database
    When the entity is updated within an atomic transaction
    Then the entity properties should reflect the updates

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Create entities with relationships in atomic transaction
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When an entity with relationships is created in an atomic transaction
    Then the entity and its relationships should be retrievable

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Support different entity types in atomic transactions
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When different types of entities are created in an atomic transaction
    Then all entity types should be retrievable

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Test error handling in atomic transactions
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When an error is triggered within an atomic transaction
    Then the appropriate error should be raised
    And the operation should fail with DatabaseConstraintError
    And the error code should be "DATABASE_CONSTRAINT_ERROR"
    And the error status should be 409
    And the transaction should be rolled back

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Verify session consistency across multiple atomic blocks
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When operations are performed across multiple atomic blocks
    Then session should maintain consistency across atomic blocks
    And both entities should be committed
    And no transaction should be reported between the blocks

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The atomic marker is cleared once the outermost block exits
    Given the application database is initialized for <adapter_type>
    When a nested atomic block succeeds on <adapter_type>
    Then the atomic marker should be set in both blocks and cleared only after the outermost one

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Search returns the total count across pages
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-total"
    When I search page <page> of size 10 for entities with description prefix "search-total"
    Then the search should return <rows> rows and a total of 25
    And the total should be exact

    Examples:
      | adapter_type | page | rows |
      | prisma       | 1    | 10   |
      | prisma       | 3    | 5    |
      | prisma       | 4    | 0    |
      | typeorm      | 1    | 10   |
      | typeorm      | 3    | 5    |
      | typeorm      | 4    | 0    |

  Scenario Outline: A first page that is not full skips the count query
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-short"
    When I search page 1 of size 50 for entities with description prefix "search-short"
    Then the search should return 25 rows and a total of 25
    And 0 COUNT queries should have run

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A full page runs one count query
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-full"
    When I search page 1 of size 10 for entities with description prefix "search-full"
    Then the search should return 10 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The total stays exact when it is below the count threshold
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-below"
    When I search page 1 of size 10 for entities with description prefix "search-below" and count threshold 100
    Then the search should return 10 rows and a total of 25
    And the total should be exact

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The total is above the count threshold when there are more rows than the threshold
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-above"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-above" and count threshold 10
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: Every page counts when the count cache is disabled
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-nocache"
    When I search page 1 of size 10 for entities with description prefix "search-nocache"
    And I search page 2 of size 10 for entities with description prefix "search-nocache"
    Then the search should return 10 rows and a total of 25
    And 2 COUNT queries should have run

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The count cache reuses the total for later pages
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-cache"
    And the search count cache is enabled with a TTL of 60 seconds
    When I search page 1 of size 10 for entities with description prefix "search-cache"
    And I search page 2 of size 10 for entities with description prefix "search-cache"
    And I search page 3 of size 10 for entities with description prefix "search-cache"
    Then the search should return 5 rows and a total of 25
    And 1 COUNT queries should have run

    Examples:
      | adapter_type |
      | prisma |
      | typeorm |

  Scenario Outline: The count cache counts again after its TTL expires
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-expire"
    And the search count cache is enabled with a TTL of 1 seconds
    When I search page 1 of size 10 for entities with description prefix "search-expire"
    And the cached search total expires
    And I search page 2 of size 10 for entities with description prefix "search-expire"
    Then 2 COUNT queries should have run

    Examples:
      | adapter_type |
      | prisma |
      | typeorm |

  Scenario Outline: The configured count threshold applies when the search sets none
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-config"
    And the search count threshold config is 10
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-config"
    Then the search should return 10 rows and a total of at least 11
    And the total should be estimated

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: A total equal to the count threshold is exact
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-edge"
    When I search page 1 of size 10 for entities with description prefix "search-edge" and count threshold 25
    Then the search should return 10 rows and a total of 25
    And the total should be exact
    And 0 EXPLAIN estimates should have run

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: The estimate above the count threshold is close to the real total on PostgreSQL
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "search-estimate"
    And the table statistics are refreshed
    When I search page 1 of size 10 for entities with description prefix "search-estimate" and count threshold 10
    Then the search should return 10 rows and a total of 25
    And the total should be estimated

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: The count cache keeps the totals of different searches apart
    Given the application database is initialized for <adapter_type>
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
      | adapter_type |
      | prisma |
      | typeorm |

  Scenario Outline: Search filters match the expected entities
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities exist with these descriptions: apple,banana,cherry,NULL
    When I filter the descriptions with <operation> and value "<value>"
    Then the filter should match <count> entities

    Examples:
      | adapter_type | operation             | value        | count |
      | prisma       | EQUAL                 | apple        | 1     |
      | prisma       | NOT_EQUAL             | apple        | 2     |
      | prisma       | LESS_THAN             | banana       | 1     |
      | prisma       | LESS_THAN_OR_EQUAL    | banana       | 2     |
      | prisma       | GREATER_THAN          | banana       | 1     |
      | prisma       | GREATER_THAN_OR_EQUAL | banana       | 2     |
      | prisma       | LIKE                  | an           | 1     |
      | prisma       | LIKE                  | AN           | 0     |
      | prisma       | ILIKE                 | AN           | 1     |
      | prisma       | STARTS_WITH           | ch           | 1     |
      | prisma       | ENDS_WITH             | ana          | 1     |
      | prisma       | CONTAINS              | rr           | 1     |
      | prisma       | CONTAINS              | RR           | 0     |
      | prisma       | IS_NULL               | x            | 1     |
      | prisma       | IS_NULL               | NULL         | 1     |
      | prisma       | IS_NOT_NULL           | x            | 3     |
      | prisma       | IN_LIST               | apple,cherry | 2     |
      | prisma       | NOT_IN_LIST           | apple        | 2     |
      | prisma       | LIKE                  | %            | 0     |
      | typeorm      | EQUAL                 | apple        | 1     |
      | typeorm      | NOT_EQUAL             | apple        | 2     |
      | typeorm      | LESS_THAN             | banana       | 1     |
      | typeorm      | LESS_THAN_OR_EQUAL    | banana       | 2     |
      | typeorm      | GREATER_THAN          | banana       | 1     |
      | typeorm      | GREATER_THAN_OR_EQUAL | banana       | 2     |
      | typeorm      | LIKE                  | an           | 1     |
      | typeorm      | LIKE                  | AN           | 0     |
      | typeorm      | ILIKE                 | AN           | 1     |
      | typeorm      | STARTS_WITH           | ch           | 1     |
      | typeorm      | ENDS_WITH             | ana          | 1     |
      | typeorm      | CONTAINS              | rr           | 1     |
      | typeorm      | CONTAINS              | RR           | 0     |
      | typeorm      | IS_NULL               | x            | 1     |
      | typeorm      | IS_NULL               | NULL         | 1     |
      | typeorm      | IS_NOT_NULL           | x            | 3     |
      | typeorm      | IN_LIST               | apple,cherry | 2     |
      | typeorm      | NOT_IN_LIST           | apple        | 2     |
      | typeorm      | LIKE                  | %            | 0     |

  Scenario Outline: A filter with a null value is ignored
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities exist with these descriptions: apple,banana,NULL
    When I filter the descriptions with EQUAL and a null value
    Then the filter should match 3 entities

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Sorting orders the matching entities
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities exist with these descriptions: banana,apple,cherry
    When I sort the descriptions <order>
    Then the sorted descriptions should be "<expected>"

    Examples:
      | adapter_type | order      | expected            |
      | prisma       | ASCENDING  | apple,banana,cherry |
      | prisma       | DESCENDING | cherry,banana,apple |
      | typeorm      | ASCENDING  | apple,banana,cherry |
      | typeorm      | DESCENDING | cherry,banana,apple |

  Scenario Outline: Several sort keys break ties in order
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities exist with these descriptions: same,same,same,other
    When I sort by description ascending and then rank descending
    Then the sorted ranks should be "3,2,1,0"

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Filter, sort and pagination combine with an exact total
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 45 searchable entities exist with description prefix "combined"
    When I search ranks below 15 sorted descending on page 2 of size 5
    Then the ranks should be "9,8,7,6,5" with a total of 15

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Pages are stable when no sort is given
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "stable"
    When I read 3 pages of size 10 without a sort
    Then the pages should be disjoint and ordered by uuid

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: Invalid searches are rejected with <error>
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When I run a search with <problem>
    Then the operation should fail with <error>

    Examples:
      | adapter_type | problem                      | error                |
      | prisma       | an unknown field             | InvalidArgumentError |
      | prisma       | an unknown sort              | InvalidArgumentError |
      | prisma       | page zero                    | InvalidArgumentError |
      | prisma       | a deep page                  | OutOfRangeError      |
      | prisma       | a list filter without a list | InvalidArgumentError |
      | typeorm      | an unknown field             | InvalidArgumentError |
      | typeorm      | an unknown sort              | InvalidArgumentError |
      | typeorm      | page zero                    | InvalidArgumentError |
      | typeorm      | a deep page                  | OutOfRangeError      |
      | typeorm      | a list filter without a list | InvalidArgumentError |

  Scenario Outline: A search input DTO drives the search
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And 25 searchable entities exist with description prefix "dto"
    When the search input DTO with page "2" and page size "5" is validated and searched
    Then the search should return 5 rows and a total of 25

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: An invalid search input DTO is rejected before any query
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When the search input DTO with page "0" and page size "5" is validated
    Then the operation should fail with InvalidArgumentError

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  Scenario Outline: A caller where clause is combined with the filters
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And entities exist with these descriptions: apple,avocado,banana
    When I search ranks from 1 upwards with the caller where clause for descriptions starting with "a"
    Then the search should return 1 rows and a total of 1

    Examples:
      | adapter_type |
      | prisma       |

  Scenario Outline: The maximum number of items can be lowered per search
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When I search page 3 of size 10 with a maximum of 20 items
    Then the operation should fail with OutOfRangeError
    And the error status should be 400

    Examples:
      | adapter_type |
      | prisma       |

  Scenario Outline: A search over a join counts the distinct rows
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And an author with posts titled "x,y,z" exists
    When I search the posts of that author through a query builder with a page size of 2
    Then the posts should be "x,y" with a total of 3

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: Entities are fetched by UUID through the adapter
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When <count> entities are created through the adapter
    Then every created entity should be fetched by UUID through the adapter

    Examples:
      | adapter_type | count |
      | typeorm      | 1     |
      | typeorm      | 3     |

  Scenario Outline: An unknown UUID returns no entity through the adapter
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a random UUID is fetched through the adapter
    Then no entity should be returned

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: A malformed UUID is an invalid argument
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When the malformed UUID "not-a-uuid" is fetched through the adapter
    Then the operation should fail with InvalidArgumentError

    Examples:
      | adapter_type |
      | typeorm      |

  Scenario Outline: Entities deleted through the adapter by <method> are gone
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When 3 entities are created through the adapter
    And the created entities are deleted through the adapter by <method>
    Then no created entity should be fetched by UUID through the adapter

    Examples:
      | adapter_type | method |
      | typeorm      | delete |
      | typeorm      | bulk   |

  Scenario Outline: A failing <statement_kind> through the adapter raises a database query error
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    When a statement on a missing table is run as <statement_kind> through the adapter
    Then a DatabaseQueryError should be raised
    And the error code should be "DATABASE_QUERY_ERROR"
    And the adapter should remain usable

    Examples:
      | adapter_type | statement_kind |
      | typeorm      | execute        |
      | typeorm      | scalars        |
      | prisma       | execute        |
      | prisma       | scalars        |

  Scenario Outline: <statement_kind> binds its parameters through the <adapter_type> adapter
    Given the application database is initialized for <adapter_type>
    When the value "it's'; DROP TABLE accounts; --" is bound to a statement run as <statement_kind>
    Then the statement should return the value "it's'; DROP TABLE accounts; --" as <statement_kind>

    Examples:
      | adapter_type | statement_kind |
      | typeorm      | execute        |
      | typeorm      | scalars        |
      | prisma       | execute        |
      | prisma       | scalars        |

  Scenario Outline: TLS modes of the <kind> driver against a server without TLS
    When I connect to postgres through the <kind> driver with TLS mode <tls_mode>
    Then the connection should be <outcome>

    Examples:
      | kind    | tls_mode | outcome     |
      | prisma  | none     | unencrypted |
      | prisma  | require  | rejected    |
      | typeorm | none     | unencrypted |
      | typeorm | require  | rejected    |

  Scenario Outline: The <kind> driver applies <setting> from the configuration
    When I read <setting> from a <kind> postgres connection configured with <field> <value>
    Then the session setting should be <expected>

    Examples:
      | kind    | setting           | field                | value | expected |
      | prisma  | statement_timeout | STATEMENT_TIMEOUT_MS | 5000  | 5s       |
      | prisma  | lock_timeout      | LOCK_TIMEOUT_MS      | 1500  | 1500ms   |
      | prisma  | application_name  | APPLICATION_NAME     | "api" | api      |
      | typeorm | statement_timeout | STATEMENT_TIMEOUT_MS | 5000  | 5s       |
      | typeorm | lock_timeout      | LOCK_TIMEOUT_MS      | 1500  | 1500ms   |
      | typeorm | application_name  | APPLICATION_NAME     | "api" | api      |

  Scenario Outline: The <adapter_type> module is wired through <style>
    Given the application database is initialized for <adapter_type> through <style>
    And test entities are defined
    Then the module providers should be exposed
    When a new entity is created in an atomic transaction
    Then the entity should be retrievable

    Examples:
      | adapter_type | style        |
      | prisma       | forRoot      |
      | prisma       | forRootAsync |
      | typeorm      | forRoot      |
      | typeorm      | forRootAsync |

  Scenario: The atomic runner maps a driver error that escapes a unit of work
    Given the application database is initialized for prisma
    And test entities are defined
    And an entity exists in the database
    When the runner executes a duplicate insert
    Then the operation should fail with DatabaseConstraintError

  Scenario: A foreign key violation inside an atomic transaction is a constraint error
    Given the application database is initialized for prisma
    And test entities are defined
    When a post for a missing author is created within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error status should be 409

  Scenario: A missing record is a not found error
    Given the application database is initialized for prisma
    And test entities are defined
    When a missing entity is updated through the runner
    Then the operation should fail with NotFoundError
    And the error code should be "NOT_FOUND"
    And the error status should be 404

  Scenario: A failing raw query is classified by its SQLSTATE
    Given the application database is initialized for prisma
    And test entities are defined
    When an invalid cast is run through the runner
    Then the operation should fail with InvalidArgumentError
    And the error status should be 400

  Scenario: A thrown domain error passes through the runner unchanged
    Given the application database is initialized for prisma
    And test entities are defined
    When the runner executes work that throws a plain error
    Then the operation should fail with Error

  Scenario Outline: The database url is built from the connection settings
    When the Postgres url is built for user "<user>" with password "<password>" on database "<database>"
    Then the Postgres url should be "<url>"

    Examples:
      | user | password | database | url                                                |
      | app  | secret   | main     | postgresql://app:secret@db.local:5432/main         |
      | app  |          | main     | postgresql://app@db.local:5432/main                |
      | a@b  | p:w/d    | my db    | postgresql://a%40b:p%3Aw%2Fd@db.local:5432/my%20db |

  Scenario: Driver errors from raw repository use are mapped by the runner
    Given the application database is initialized for typeorm
    And test entities are defined
    When a duplicate entity is saved through the raw repository within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error should keep the driver error as its cause

  Scenario: The update time moves when an entity is updated
    Given the application database is initialized for typeorm
    And test entities are defined
    And an entity exists in the database
    When the entity is updated within an atomic transaction
    Then the entity update time should have moved

  Scenario: The section settings are applied to the connection
    Given the application database is initialized for typeorm with application name "bdd-typeorm" and statement timeout 15000 milliseconds
    Then the connection should report application name "bdd-typeorm" and statement timeout "15s"

  Scenario: Soft deleted entities are hidden and can be restored
    Given the application database is initialized for typeorm
    And test entities are defined
    When 1 entities are created through the adapter
    And the created entity is soft deleted twice
    Then the first soft delete should report success and the second failure
    And the entity should be hidden but available with deleted rows
    When the created entity is restored
    Then the entity should be visible again

  Scenario Outline: Changes to the immutable field <field> are rejected
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    And an entity exists in the database with rank 3
    When the immutable field "<field>" of the entity is changed
    Then the operation should fail with InvalidArgumentError
    And the entity should have rank 3

    Examples:
      | adapter_type | field     |
      | typeorm      | uuid      |
      | typeorm      | createdAt |
      | typeorm      | updatedAt |
      | typeorm      | deletedAt |

  Scenario: A statement with parameters returns rows
    Given the application database is initialized for typeorm
    And test entities are defined
    And an entity exists in the database with rank 5
    When the entity is selected by its email with a parameterised statement
    Then the statement should return the rank 5

  Scenario: Constraint failures are mapped to domain errors
    Given the application database is initialized for typeorm
    And test entities are defined
    When the constraint failures of the adapter are provoked
    Then the duplicate should be a DatabaseConstraintError
    And the restricted delete should be a DatabaseConstraintError
    And the missing value should be a DatabaseIntegrityError

  Scenario: The health check reports the database as up
    Given the application database is initialized for typeorm
    And test entities are defined
    When the health check runs with the key "postgres"
    Then the health result should be up under the key "postgres"

  Scenario: The health check reports down once the connection is gone
    Given the application database is initialized for typeorm
    And test entities are defined
    When the health check runs against a destroyed data source
    Then the health result should be down with code "DATABASE_UNAVAILABLE"

  Scenario: Migrations run, report and revert through a command line data source
    Given the application database is initialized for typeorm
    And test entities are defined
    When the widgets migration is run and reverted through a command line data source
    Then the migration run should have reported pending work, applied it and left nothing pending
    And the widgets table should be gone after the revert

  Scenario: Raw data source options are accepted by forRoot
    Given the application database is initialized for typeorm
    And test entities are defined
    When a module is built from raw data source options with a count threshold of 5
    Then the service should report the count threshold 5

  Scenario Outline: No transaction is reported outside a decorated method
    Given the application database is initialized for <adapter_type>
    And test entities are defined
    Then no transaction should be reported outside an atomic block

    Examples:
      | adapter_type |
      | prisma       |
      | typeorm      |

  @needs-otel-collector
  Scenario Outline: SQLAlchemy queries emit database spans
    Given adapter spans are exported to the collector
    When I run a query through the <db_type> SQLAlchemy adapter
    Then the collector should have a database span for "<system>" containing statement "span_probe"

    Examples:
      | db_type  | system     |
      | postgres | postgresql |

  Rule: In-memory search
    There is no ArchiPy feature for this area; these scenarios follow the search scenarios above, run against searchInMemory, matchesFilter and sortRows from core, so that mocks and unit tests behave like the SQL adapters.
    The like operation matches as a case-sensitive substring in memory; it does not interpret SQL wildcards.
    Null values never satisfy an ordering comparison, sort first in ascending order and last in descending order.

    Background:
      Given the in-memory rows:
        | name  | rank | nickname | joined     |
        | alice | 1    | ali      | 2024-01-01 |
        | bob   | 2    | null     | 2024-02-01 |
        | carol | 3    | caz      | 2024-03-01 |
        | dave  | 4    | null     | 2024-04-01 |
        | Erin  | 5    | Eri      | 2024-05-01 |

    Scenario Outline: The <operation> filter on <field> with <value> keeps the matching rows
      When the rows are searched with the filter "<field>" "<operation>" <value>
      Then the matching names are "<names>"
      And the total count is <count>
      And the total count is not estimated

      Examples: Filter operations
        | field    | operation             | value  | names                 | count |
        | rank     | EQUAL                 | 2      | bob                   | 1     |
        | rank     | NOT_EQUAL             | 2      | alice,carol,dave,Erin | 4     |
        | rank     | LESS_THAN             | 3      | alice,bob             | 2     |
        | rank     | LESS_THAN_OR_EQUAL    | 3      | alice,bob,carol       | 3     |
        | rank     | GREATER_THAN          | 3      | dave,Erin             | 2     |
        | rank     | GREATER_THAN_OR_EQUAL | 3      | carol,dave,Erin       | 3     |
        | rank     | IN_LIST               | [1, 5] | alice,Erin            | 2     |
        | rank     | NOT_IN_LIST           | [1, 5] | bob,carol,dave        | 3     |
        | name     | LIKE                  | "a"    | alice,carol,dave      | 3     |
        | name     | ILIKE                 | "E"    | alice,dave,Erin       | 3     |
        | name     | STARTS_WITH           | "c"    | carol                 | 1     |
        | name     | ENDS_WITH             | "e"    | alice,dave            | 2     |
        | name     | CONTAINS              | "ar"   | carol                 | 1     |
        | nickname | IS_NULL               | null   | bob,dave              | 2     |
        | nickname | IS_NOT_NULL           | null   | alice,carol,Erin      | 3     |
        | nickname | LESS_THAN             | "d"    | alice,carol,Erin      | 3     |
        | nickname | EQUAL                 | null   | alice,bob,carol,dave,Erin | 5 |
        | rank     | LESS_THAN             | 0      |                       | 0     |

    Scenario: A date filter compares by instant
      When the rows are searched with the date filter "joined" "GREATER_THAN" "2024-03-01"
      Then the matching names are "dave,Erin"

    Scenario: A date equality filter compares by instant
      When the rows are searched with the date filter "joined" "EQUAL" "2024-02-01"
      Then the matching names are "bob"

    Scenario: Several filters must all match
      When the rows are searched with the filters:
        | field | operation    | value |
        | rank  | GREATER_THAN | 1     |
        | rank  | LESS_THAN    | 5     |
        | name  | CONTAINS     | "o"   |
      Then the matching names are "bob,carol"

    Scenario: A text operation matches no row whose column is not text
      When the rows are searched with the filter "rank" "STARTS_WITH" "1"
      Then the matching names are ""
      And the total count is 0

    Scenario: A text operation on a number column matches nothing for a text filter
      When the rows are searched through matchesFilter with the filter "rank" "CONTAINS" "1"
      Then the row does not match

    Scenario Outline: Sorting by <column> <order> orders the rows
      When the rows are searched sorted by <sorts>
      Then the matching names are "<names>"

      Examples: Sort orders
        | column   | order      | sorts                               | names                     |
        | rank     | ASCENDING  | rank ASCENDING                      | alice,bob,carol,dave,Erin |
        | rank     | DESCENDING | rank DESCENDING                     | Erin,dave,carol,bob,alice |
        | name     | ASCENDING  | name ASCENDING                      | Erin,alice,bob,carol,dave |
        | nickname | ASCENDING  | nickname ASCENDING, rank ASCENDING  | bob,dave,Erin,alice,carol |
        | nickname | DESCENDING | nickname DESCENDING, rank ASCENDING | carol,alice,Erin,bob,dave |
        | joined   | DESCENDING | joined DESCENDING                   | Erin,dave,carol,bob,alice |
        | mixed    | mixed      | nickname ASCENDING, rank DESCENDING | dave,bob,Erin,alice,carol |

    Scenario: Sorting does not change the order of the input rows
      When the rows are searched sorted by rank DESCENDING
      Then the input rows are still in their original order

    Scenario: No sort keeps the original order
      When the rows are searched without a query
      Then the matching names are "alice,bob,carol,dave,Erin"
      And the total count is 5

    Scenario Outline: Page <page> of size <size> returns <names>
      When the rows are searched sorted by rank ASCENDING on page <page> of size <size>
      Then the matching names are "<names>"
      And the total count is 5

      Examples: Pages
        | page | size | names                     |
        | 1    | 2    | alice,bob                 |
        | 2    | 2    | carol,dave                |
        | 3    | 2    | Erin                      |
        | 4    | 2    |                           |
        | 1    | 10   | alice,bob,carol,dave,Erin |

    Scenario: The total count ignores pagination
      When the rows are searched with the filter "rank" "GREATER_THAN" 1 on page 1 of size 2
      Then the matching names are "bob,carol"
      And the total count is 4

    Scenario: Pagination beyond the item limit is out of range
      When the rows are searched sorted by rank ASCENDING on page 3 of size 2 limited to 4 items
      Then the operation should fail with OutOfRangeError

    Scenario: An invalid page is rejected
      When the rows are searched sorted by rank ASCENDING on page 0 of size 2
      Then the operation should fail with InvalidArgumentError

    Scenario Outline: An invalid filter <problem> is rejected before any row is read
      When the rows are searched with the filter "rank" "<operation>" <value>
      Then the operation should fail with InvalidArgumentError

      Examples: Invalid filters
        | problem                     | operation | value |
        | with an unknown operation   | BETWEEN   | 1     |
        | list operation on a scalar  | IN_LIST   | 1     |
        | text operation on a boolean | CONTAINS  | true  |

    Scenario: Matching a single row with matchesFilter
      When the row at rank 3 is matched against the filter "name" "EQUAL" "carol"
      Then the row matches
