@needs-postgres
Feature: TypeORM Atomic Transactions on PostgreSQL
  Mirrors ArchiPy atomic_transactions_postgres.feature for the TypeORM driver of @archinest/postgres-typeorm, run against a real PostgreSQL container.
  Differences from ArchiPy: there are no separate async scenarios because every ArchiNest operation is asynchronous, and the SQLAlchemy atomic marker is observed through TypeOrmAdapter.isInTransaction.
  ArchiPy fetches entities through adapter methods named by sync and async mode; ArchiNest has one adapter, so those scenarios run once.
  ArchiPy raises a database query error for a failing statement; ArchiNest maps driver failures through mapTypeOrmError to the DatabaseError family.
  ArchiPy sqlalchemy_multiple_databases.feature is not applicable: the modules register one database per application, with no registries of named session managers, and its scenarios run on SQLite.
  Scenarios beyond ArchiPy cover propagation modes, soft deletion, immutable field protection, the health check, migrations and the module options.
  Not applicable to ArchiNest from atomic_transactions_postgres.feature: the async twins (one asynchronous API); the SQLAlchemy session manager inspection and asyncio extension unit scenarios; the database span scenarios, because the adapters emit no spans; the count cache scenarios (reuse, TTL, separate searches, async), because there is no count cache; searches of select distinct and grouped shapes and a search with its own limit, because the search returns whole entities and owns paging; and prepare threshold and disabled prepared statement settings. ArchiPy create multiple entities and complex relationships scenarios map to the nested commit and the posts scenarios. The prefer TLS mode does not exist in the section, which offers disable, require, verify-ca and verify-full.

  Scenario: Create and retrieve entity in atomic transaction
    Given the TypeORM application database is initialized
    When a new account is created in an atomic transaction
    Then the account should be retrievable

  Scenario: Handle transaction rollback on exception
    Given the TypeORM application database is initialized
    When a new account creation fails within an atomic transaction
    Then no account should exist in the database
    And the database connection should remain usable

  Scenario: A failed nested atomic transaction rolls back the outer transaction
    Given the TypeORM application database is initialized
    When nested atomic transactions are executed and the inner one fails
    Then the outer transaction should be rolled back

  Scenario: A nested atomic call commits together with its outer call
    Given the TypeORM application database is initialized
    When nested atomic transactions are executed successfully
    Then both accounts should be committed
    And the outer call should have reported an active transaction

  Scenario: A nested atomic call joins the database transaction of its outer call
    Given the TypeORM application database is initialized
    When the transaction ids of an outer and a nested atomic call are read
    Then the transaction ids should be the same

  Scenario: A requires-new call opens its own database transaction
    Given the TypeORM application database is initialized
    When the transaction ids of an outer and a requires-new atomic call are read
    Then the transaction ids should differ

  Scenario: An independent inner transaction survives the rollback of the outer one
    Given the TypeORM application database is initialized
    When an outer transaction with a requires-new inner call fails
    Then only the independent account should exist

  Scenario: Savepoints keep the outer transaction after a caught nested failure
    Given the TypeORM application database is initialized
    When nested atomic transactions run with savepoints and one inner fails
    Then the savepoint transaction should commit the outer write and discard the failed inner one

  Scenario: Multilevel savepoints roll back only the failing level
    Given the TypeORM application database is initialized
    When multilevel savepoint transactions are executed
    Then the outer transaction should commit the surviving savepoint level

  Scenario: A default nested failure inside a savepoint rolls back the transaction
    Given the TypeORM application database is initialized
    When a savepoint wraps a nested default atomic failure
    Then the mixed-mode transaction should be rolled back

  Scenario: Mandatory propagation requires an open transaction
    Given the TypeORM application database is initialized
    When a mandatory atomic call is made without a transaction
    Then the operation should fail with TransactionNotActiveError
    And no account should exist in the database

  Scenario: Never propagation rejects an open transaction
    Given the TypeORM application database is initialized
    When a never atomic call is made inside a transaction
    Then the operation should fail with TransactionAlreadyActiveError
    And no account should exist in the database

  Scenario: Update entities in atomic transaction
    Given the TypeORM application database is initialized
    And an account exists in the database with rank 1
    When the account is updated to rank 9 within an atomic transaction
    Then the account should have rank 9
    And the account update time should have moved

  Scenario: Create entities with relationships in atomic transaction
    Given the TypeORM application database is initialized
    When an account with 3 posts is created in an atomic transaction
    Then the account and its 3 posts should be retrievable

  Scenario: Support different entity types in atomic transactions
    Given the TypeORM application database is initialized
    When different types of entities are created in an atomic transaction
    Then all entity types should be retrievable

  Scenario: Test error handling in atomic transactions
    Given the TypeORM application database is initialized
    When a duplicate account is created within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error code should be "DATABASE_CONSTRAINT_ERROR"
    And the error status should be 409
    And no account should exist in the database

  Scenario: Driver errors from raw repository use are mapped by the runner
    Given the TypeORM application database is initialized
    When a duplicate account is saved through the raw repository within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error should keep the driver error as its cause

  Scenario: Verify session consistency across multiple atomic blocks
    Given the TypeORM application database is initialized
    When operations are performed across multiple atomic blocks
    Then both accounts should be committed
    And no transaction should be reported between the blocks

  Scenario: The atomic marker is cleared once the outermost block exits
    Given the TypeORM application database is initialized
    When a nested atomic block succeeds
    Then the transaction should be reported in both blocks and cleared only after the outermost one

  Scenario: No transaction is reported outside a decorated method
    Given the TypeORM application database is initialized
    Then no transaction should be reported outside an atomic block

  Scenario Outline: The TypeORM module is wired through <style>
    Given the TypeORM application database is initialized through <style>
    Then the data source, service, adapter, port and runner should be exposed
    When a new account is created in an atomic transaction
    Then the account should be retrievable

    Examples:
      | style        |
      | forRoot      |
      | forRootAsync |

  Scenario: The section settings are applied to the connection
    Given the TypeORM application database is initialized with application name "bdd-typeorm" and statement timeout 15000 milliseconds
    Then the connection should report application name "bdd-typeorm" and statement timeout "15s"

  Scenario Outline: The driver applies <setting> from the configuration
    Given the TypeORM application database is initialized with <field> set to <value>
    Then the connection setting "<setting>" should be "<expected>"

    Examples:
      | setting           | field                | value  | expected |
      | statement_timeout | STATEMENT_TIMEOUT_MS | 5000   | 5s       |
      | lock_timeout      | LOCK_TIMEOUT_MS      | 1500   | 1500ms   |
      | application_name  | APPLICATION_NAME     | api    | api      |

  Scenario Outline: Entities are fetched by UUID through the adapter
    Given the TypeORM application database is initialized
    When <count> accounts are created through the adapter
    Then every created account should be fetched by UUID through the adapter

    Examples:
      | count |
      | 1     |
      | 3     |

  Scenario: An unknown UUID returns no entity through the adapter
    Given the TypeORM application database is initialized
    When a random UUID is fetched through the adapter
    Then no account should be returned

  Scenario: A malformed UUID is an invalid argument
    Given the TypeORM application database is initialized
    When the malformed UUID "not-a-uuid" is fetched through the adapter
    Then the operation should fail with InvalidArgumentError

  Scenario Outline: Entities deleted through the adapter by <method> are gone
    Given the TypeORM application database is initialized
    When 3 accounts are created through the adapter
    And the created accounts are deleted through the adapter by <method>
    Then no created account should be fetched by UUID through the adapter

    Examples:
      | method |
      | delete |
      | bulk   |

  Scenario: Soft deleted entities are hidden and can be restored
    Given the TypeORM application database is initialized
    When 1 accounts are created through the adapter
    And the created account is soft deleted twice
    Then the first soft delete should report success and the second failure
    And the account should be hidden but available with deleted rows
    When the created account is restored
    Then the account should be visible again

  Scenario Outline: Changes to the immutable field <field> are rejected
    Given the TypeORM application database is initialized
    And an account exists in the database with rank 3
    When the immutable field "<field>" of the account is changed
    Then the operation should fail with InvalidArgumentError
    And the account should have rank 3

    Examples:
      | field     |
      | uuid      |
      | createdAt |
      | updatedAt |
      | deletedAt |

  Scenario: A failing statement through the adapter raises a database query error
    Given the TypeORM application database is initialized
    When a statement on a missing table is run through the adapter
    Then the operation should fail with DatabaseQueryError
    And the error code should be "DATABASE_QUERY_ERROR"
    And the adapter should remain usable

  Scenario: A statement with parameters returns rows
    Given the TypeORM application database is initialized
    And an account exists in the database with rank 5
    When the account is selected by its email with a parameterised statement
    Then the statement should return the rank 5

  Scenario: Constraint failures are mapped to domain errors
    Given the TypeORM application database is initialized
    When the constraint failures of the adapter are provoked
    Then the duplicate should be a DatabaseConstraintError
    And the restricted delete should be a DatabaseConstraintError
    And the missing value should be a DatabaseIntegrityError

  Scenario: The health check reports the database as up
    Given the TypeORM application database is initialized
    When the health check runs with the key "postgres"
    Then the health result should be up under the key "postgres"

  Scenario: The health check reports down once the connection is gone
    Given the TypeORM application database is initialized
    When the health check runs against a destroyed data source
    Then the health result should be down with code "DATABASE_UNAVAILABLE"

  Scenario: Migrations run, report and revert through a command line data source
    Given the TypeORM application database is initialized
    When the widgets migration is run and reverted through a command line data source
    Then the migration run should have reported pending work, applied it and left nothing pending
    And the widgets table should be gone after the revert

  Scenario: Raw data source options are accepted by forRoot
    Given the TypeORM application database is initialized
    When a module is built from raw data source options with a count threshold of 5
    Then the service should report the count threshold 5

  Scenario Outline: TLS mode <mode> against a server without TLS
    Given the TypeORM application database is initialized
    When a connection is opened with TLS mode "<mode>"
    Then the connection should be <outcome>

    Examples:
      | mode    | outcome  |
      | disable | accepted |
      | require | refused  |
