@needs-postgres
Feature: Prisma Atomic Transactions on PostgreSQL
  Mirrors ArchiPy atomic_transactions_postgres.feature for the Prisma driver of @archinest/postgres-prisma, run against a real PostgreSQL container.
  Differences from ArchiPy: there are no separate async scenarios because every ArchiNest operation is asynchronous, and nothing is rolled back by a session manager but by the @Atomic() decorator and AtomicRunner.
  The @Atomic marker scenarios observe PostgresAdapter.isInTransaction, which replaces the SQLAlchemy atomic marker.
  The savepoint scenarios use the nested propagation, which the Prisma adapter of nestjs-cls turns into a savepoint.
  ArchiPy sqlalchemy_multiple_databases.feature is not applicable: the modules register one database per application, with no registries of named session managers, and its scenarios run on SQLite.
  Scenarios beyond ArchiPy cover the propagation modes of AtomicRunner, the Nest module wiring and the Prisma error mapping.
  Not applicable to the Prisma driver from atomic_transactions_postgres.feature: the async twins (one asynchronous API); the SQLAlchemy session manager inspection and asyncio extension unit scenarios; the database span scenarios, because the adapters emit no spans; the count cache scenarios (reuse, TTL, separate searches, async), because there is no count cache; searches of select distinct and grouped shapes and a search with its own limit, because the search returns whole entities and owns paging; and prepare threshold and disabled prepared statement settings. The Prisma driver has no adapter that fetches or deletes entities by UUID, no TLS mode or session setting in the url, and no count threshold, so those ArchiPy scenarios run only in the TypeORM feature. ArchiPy create multiple entities and complex relationships scenarios map to the nested commit and the posts scenarios.

  Scenario: Create and retrieve entity in atomic transaction
    Given the Prisma application database is initialized
    When a new account is created in an atomic transaction
    Then the account should be retrievable

  Scenario: Handle transaction rollback on exception
    Given the Prisma application database is initialized
    When a new account creation fails within an atomic transaction
    Then no account should exist in the database
    And the database connection should remain usable

  Scenario: A failed nested atomic transaction rolls back the outer transaction
    Given the Prisma application database is initialized
    When nested atomic transactions are executed and the inner one fails
    Then the outer transaction should be rolled back

  Scenario: A nested atomic call commits together with its outer call
    Given the Prisma application database is initialized
    When nested atomic transactions are executed successfully
    Then both accounts should be committed
    And the outer call should have reported an active transaction

  Scenario: A nested atomic call joins the database transaction of its outer call
    Given the Prisma application database is initialized
    When the transaction ids of an outer and a nested atomic call are read
    Then the transaction ids should be the same

  Scenario: A requires-new call opens its own database transaction
    Given the Prisma application database is initialized
    When the transaction ids of an outer and a requires-new atomic call are read
    Then the transaction ids should differ

  Scenario: An independent inner transaction survives the rollback of the outer one
    Given the Prisma application database is initialized
    When an outer transaction with a requires-new inner call fails
    Then only the independent account should exist

  Scenario: Savepoints keep the outer transaction after a caught nested failure
    Given the Prisma application database is initialized
    When nested atomic transactions run with savepoints and one inner fails
    Then the savepoint transaction should commit the outer write and discard the failed inner one

  Scenario: Multilevel savepoints roll back only the failing level
    Given the Prisma application database is initialized
    When multilevel savepoint transactions are executed
    Then the outer transaction should commit the surviving savepoint level

  Scenario: A default nested failure inside a savepoint rolls back the transaction
    Given the Prisma application database is initialized
    When a savepoint wraps a nested default atomic failure
    Then the mixed-mode transaction should be rolled back

  Scenario: Mandatory propagation requires an open transaction
    Given the Prisma application database is initialized
    When a mandatory atomic call is made without a transaction
    Then the operation should fail with TransactionNotActiveError
    And no account should exist in the database

  Scenario: Never propagation rejects an open transaction
    Given the Prisma application database is initialized
    When a never atomic call is made inside a transaction
    Then the operation should fail with TransactionAlreadyActiveError
    And no account should exist in the database

  Scenario: Update entities in atomic transaction
    Given the Prisma application database is initialized
    And an account exists in the database with rank 1
    When the account is updated to rank 9 within an atomic transaction
    Then the account should have rank 9

  Scenario: Create entities with relationships in atomic transaction
    Given the Prisma application database is initialized
    When an account with 3 posts is created in an atomic transaction
    Then the account and its 3 posts should be retrievable

  Scenario: Support different entity types in atomic transactions
    Given the Prisma application database is initialized
    When different types of entities are created in an atomic transaction
    Then all entity types should be retrievable

  Scenario: Test error handling in atomic transactions
    Given the Prisma application database is initialized
    When a duplicate account is created within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error code should be "DATABASE_CONSTRAINT_ERROR"
    And the error status should be 409
    And no account should exist in the database

  Scenario: A foreign key violation inside an atomic transaction is a constraint error
    Given the Prisma application database is initialized
    When a post for a missing author is created within an atomic transaction
    Then the operation should fail with DatabaseConstraintError
    And the error status should be 409

  Scenario: Verify session consistency across multiple atomic blocks
    Given the Prisma application database is initialized
    When operations are performed across multiple atomic blocks
    Then both accounts should be committed
    And no transaction should be reported between the blocks

  Scenario: The atomic marker is cleared once the outermost block exits
    Given the Prisma application database is initialized
    When a nested atomic block succeeds
    Then the transaction should be reported in both blocks and cleared only after the outermost one

  Scenario: No transaction is reported outside a decorated method
    Given the Prisma application database is initialized
    Then no transaction should be reported outside an atomic block

  Scenario Outline: The Prisma module is wired through <style>
    Given the Prisma application database is initialized through <style>
    When a new account is created in an atomic transaction
    Then the account should be retrievable
    And the PrismaClientRef token should expose the same client

    Examples:
      | style        |
      | forRoot      |
      | forRootAsync |

  Scenario: The atomic runner maps a Prisma error that escapes a unit of work
    Given the Prisma application database is initialized
    And an account exists in the database with rank 1
    When the runner executes a duplicate insert
    Then the operation should fail with DatabaseConstraintError

  Scenario: A missing record is a not found error
    Given the Prisma application database is initialized
    When a missing account is updated through the runner
    Then the operation should fail with NotFoundError
    And the error code should be "NOT_FOUND"
    And the error status should be 404

  Scenario: A failing raw query is classified by its SQLSTATE
    Given the Prisma application database is initialized
    When an invalid cast is run through the runner
    Then the operation should fail with InvalidArgumentError
    And the error status should be 400

  Scenario: A thrown domain error passes through the runner unchanged
    Given the Prisma application database is initialized
    When the runner executes work that throws a plain error
    Then the operation should fail with Error

  Scenario Outline: The database url is built from the connection settings
    When the Postgres url is built for user "<user>" with password "<password>" on database "<database>"
    Then the Postgres url should be "<url>"

    Examples:
      | user   | password | database | url                                        |
      | app    | secret   | main     | postgresql://app:secret@db.local:5432/main |
      | app    |          | main     | postgresql://app@db.local:5432/main        |
      | a@b    | p:w/d    | my db    | postgresql://a%40b:p%3Aw%2Fd@db.local:5432/my%20db |
