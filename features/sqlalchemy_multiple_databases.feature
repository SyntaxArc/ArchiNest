Feature: Several SQLAlchemy databases of the same type
  Mirrors ArchiPy sqlalchemy_multiple_databases.feature. A database is added by importing SQLiteModule, TypeOrmModule or PostgresModule once more with a name; the Nest container is the registry, keyed by getTypeOrmAdapterToken(name) and getTransactionRunnerToken(name), and @Transactional(name) picks the database of a unit of work. The scenarios run on SQLite files and need no container.
  Differences from ArchiPy: sync and async twins are one scenario. There is no session manager registry object to hand a manager to, so the scenarios that register nothing or a text as a session manager are not applicable, as Nest resolves providers at boot and TypeScript types the options. A database name without a module fails at boot, and a unit of work called outside the container raises InternalError. The scenarios for a PostgreSQL configuration and an unknown driver given to the SQLite manager are not applicable because the options are typed, the StarRocks connect timeout is checked in the StarRocks package specs, and there is no connection pool recycle time for the in-memory database.

  Scenario: The same configuration shares one session manager
    Given two SQLite databases "first" and "second"
    Then the session manager of "first" is the session manager built again from its configuration
    And the session managers of "first" and "second" are different

  Scenario: Adapters with different configurations use their own database
    Given two SQLite databases "first" and "second"
    When an item "a" is added through the adapter of "first"
    Then the database "first" holds 1 items
    And the database "second" holds 0 items

  Scenario: A registry subclass keeps its own session manager
    Given two SQLite databases "first" and "second"
    Then the registry of "first" returns the session manager of "first"
    And the registry of "second" returns the session manager of "second"

  Scenario: The atomic decorator commits on the database of its registry
    Given two SQLite databases "first" and "second"
    When an item "b" is added in an atomic block on "second"
    Then the database "second" holds 1 items
    And the database "first" holds 0 items

  Scenario: The atomic decorator rolls back only the database of its registry
    Given two SQLite databases "first" and "second"
    When an item "c" is added in an atomic block on "first" that fails
    And an item "d" is added in an atomic block on "second"
    Then the database "first" holds 0 items
    And the database "second" holds 1 items

  Scenario: Nested atomic blocks on two databases stay independent
    Given two SQLite databases "first" and "second"
    When an item "e" is added on "first" and "f" on "second" in nested atomic blocks, then the outer block fails
    Then the database "first" holds 0 items
    And the database "second" holds 1 items

  Scenario: A registry that holds no session manager refuses to hand one out
    When a unit of work of a database is called outside the container
    Then the registry should refuse with InternalError

  Scenario: A SQLite registry builds its default session manager on first use
    When the session manager is requested from a fresh SQLite registry
    Then the registry should hand out a session manager

  Scenario: A SQLite registry reports a connection error when its default manager cannot be built
    Given the SQLite database path cannot be opened
    When the session manager is requested from a fresh SQLite registry
    Then the registry should refuse with DatabaseConnectionError
