@scylladb
Feature: ScyllaDB Adapter
  As a developer
  I want to interact with ScyllaDB using the adapter
  So that I can perform database operations in a consistent manner

  Mirrors ArchiPy scylladb_adapter.feature. ArchiNest has one asynchronous adapter, so the sync and async twins are one scenario. CQL takes ? and :name placeholders. The driver has no TLS session cache, so that setting and its column are absent. Retry delays are applied by the adapter, and the retry policy is asked for them. Scenarios that only inspect client settings or error mapping need no server.

  Background:
    Given a ScyllaDB test container is running

  @needs-scylladb
  Scenario: Create and use keyspace
    Given a ScyllaDB adapter is configured
    When I create a keyspace "test_keyspace" with replication factor 1
    Then the keyspace "test_keyspace" should be created successfully
    When I use keyspace "test_keyspace"
    Then the keyspace context should be "test_keyspace"

  @needs-scylladb
  Scenario: Create table and insert single row
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    When I create a table "users" with schema "CREATE TABLE IF NOT EXISTS users (id int PRIMARY KEY, name text, age int)"
    And I insert data into table "users" with id 1, name "Alice", age 30
    Then the table "users" should contain 1 row

  @needs-scylladb
  Scenario: Insert multiple rows and select all
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "products" with schema "CREATE TABLE IF NOT EXISTS products (id int PRIMARY KEY, name text, price double)"
    When I insert data into table "products" with id 1, name "Laptop", price 999.99
    And I insert data into table "products" with id 2, name "Mouse", price 25.50
    And I insert data into table "products" with id 3, name "Keyboard", price 75.00
    Then the table "products" should contain 3 rows

  @needs-scylladb
  Scenario: Select data with WHERE conditions
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "employees" with schema "CREATE TABLE IF NOT EXISTS employees (id int PRIMARY KEY, name text, department text)"
    And data exists in table "employees":
      | id | name | department |
      | 1  | John | IT         |
      | 2  | Jane | HR         |
      | 3  | Bob  | IT         |
    When I select from table "employees" where id equals 2
    Then the result should contain 1 row
    And the result row should have name "Jane" and department "HR"

  @needs-scylladb
  Scenario: Update data in table
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "inventory" with schema "CREATE TABLE IF NOT EXISTS inventory (id int PRIMARY KEY, item text, quantity int)"
    And data exists in table "inventory":
      | id | item   | quantity |
      | 1  | Widget | 100      |
    When I update table "inventory" setting quantity to 150 where id equals 1
    And I select from table "inventory" where id equals 1
    Then the result row should have quantity 150

  @needs-scylladb
  Scenario: Delete data from table
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "sessions_delete" with schema "CREATE TABLE IF NOT EXISTS sessions_delete (id int PRIMARY KEY, user_id int, active boolean)"
    And data exists in table "sessions_delete":
      | id | user_id | active |
      | 1  | 101     | true   |
      | 2  | 102     | true   |
    When I delete from table "sessions_delete" where id equals 1
    Then the table "sessions_delete" should contain 1 row

  @needs-scylladb
  Scenario: Execute prepared statement
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "logs" with schema "CREATE TABLE IF NOT EXISTS logs (id int PRIMARY KEY, message text, level text)"
    When I prepare statement "INSERT INTO logs (id, message, level) VALUES (:id, :message, :level)"
    And I execute prepared statement with id 1, message "Test log", level "INFO"
    Then the table "logs" should contain 1 row

  @needs-scylladb
  Scenario: Batch insert operations
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "orders" with schema "CREATE TABLE IF NOT EXISTS orders (id int PRIMARY KEY, customer text, amount double)"
    When I execute batch statements:
      | INSERT INTO orders (id, customer, amount) VALUES (1, 'Customer A', 100.00) |
      | INSERT INTO orders (id, customer, amount) VALUES (2, 'Customer B', 200.00) |
      | INSERT INTO orders (id, customer, amount) VALUES (3, 'Customer C', 300.00) |
    Then the table "orders" should contain 3 rows

  @needs-scylladb
  Scenario: Drop table
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "temp_data" with schema "CREATE TABLE IF NOT EXISTS temp_data (id int PRIMARY KEY, data text)"
    When I drop table "temp_data"
    Then the table "temp_data" should not exist

  @needs-scylladb
  Scenario: Drop keyspace
    Given a ScyllaDB adapter is configured
    And a keyspace "temp_keyspace" with replication factor 1 exists
    When I drop keyspace "temp_keyspace"
    Then the keyspace "temp_keyspace" should not exist

  @needs-scylladb
  Scenario: Count rows in table
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "items" with schema "CREATE TABLE IF NOT EXISTS items (id int PRIMARY KEY, name text, category text)"
    And data exists in table "items":
      | id | name   | category |
      | 1  | Item A | cat1     |
      | 2  | Item B | cat1     |
      | 3  | Item C | cat2     |
    When I count rows in table "items"
    Then the count result should be 3
    When I count rows in table "items" with conditions category "cat1"
    Then the count result should be 2

  @needs-scylladb
  Scenario: Check if row exists
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "users_exists" with schema "CREATE TABLE IF NOT EXISTS users_exists (id int PRIMARY KEY, username text, active boolean)"
    And data exists in table "users_exists":
      | id | username | active |
      | 1  | alice    | true   |
      | 2  | bob      | false  |
    When I check if row exists in table "users_exists" with id 1
    Then the row should exist
    When I check if row exists in table "users_exists" with id 999
    Then the row should not exist

  @needs-scylladb
  Scenario: Insert with TTL
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "cache" with schema "CREATE TABLE IF NOT EXISTS cache (key text PRIMARY KEY, value text)"
    When I insert data into table "cache" with key "temp_key", value "temp_value", ttl 3600
    Then the table "cache" should contain 1 row

  @needs-scylladb
  Scenario: Update with TTL
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "sessions_ttl" with schema "CREATE TABLE IF NOT EXISTS sessions_ttl (session_id text PRIMARY KEY, data text)"
    And data exists in table "sessions_ttl":
      | session_id | data     |
      | sess1      | old_data |
    When I update table "sessions_ttl" setting data to "new_data" with ttl 7200 where session_id equals "sess1"
    And I select from table "sessions_ttl" where session_id equals "sess1"
    Then the result row should have data "new_data"

  @needs-scylladb
  Scenario: Get connection pool statistics
    Given a ScyllaDB adapter is configured
    When I get pool statistics
    Then the pool statistics should be returned

  @needs-scylladb
  Scenario: Insert with If Not Exists
    Given a ScyllaDB adapter is configured
    And a keyspace "test_ks" with replication factor 1 exists
    And a table "inventory" with schema "CREATE TABLE IF NOT EXISTS inventory (id int PRIMARY KEY, item text, quantity int)"
    And data exists in table "inventory":
      | id | item   | quantity |
      | 1  | Widget | 100      |
    When I insert data into table "inventory" with id 1, item "some_item", quantity 500
    Then the table "inventory" should contain 1 row

  @needs-scylladb @needs-otel-collector
  Scenario: ScyllaDB queries emit Cassandra spans
    Given adapter spans are exported to the collector
    When I run a query through the ScyllaDB adapter
    Then the collector should have a span with attribute "db.system" containing "cassandra"

  @needs-scylladb
  Scenario Outline: CRUD round trip through the adapter
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "<table>"
    When I run ScyllaDB operation "insert" on table "<table>"
    And I run ScyllaDB operation "select" on table "<table>"
    Then the ScyllaDB result should be "alpha"
    When I run ScyllaDB operation "select columns" on table "<table>"
    Then the ScyllaDB result should be "alpha:False"
    When I run ScyllaDB operation "update" on table "<table>"
    And I run ScyllaDB operation "select" on table "<table>"
    Then the ScyllaDB result should be "beta"
    When I run ScyllaDB operation "insert if not exists" on table "<table>"
    And I run ScyllaDB operation "select" on table "<table>"
    Then the ScyllaDB result should be "beta"
    When I run ScyllaDB operation "count" on table "<table>"
    Then the ScyllaDB result should be "1"
    When I run ScyllaDB operation "exists" on table "<table>"
    Then the ScyllaDB result should be "True"
    When I run ScyllaDB operation "delete" on table "<table>"
    And I run ScyllaDB operation "select" on table "<table>"
    Then the ScyllaDB result should be empty
    When I run ScyllaDB operation "exists" on table "<table>"
    Then the ScyllaDB result should be "False"

    Examples:
      | table    |
      | crud_syn |

  @needs-scylladb
  Scenario Outline: Operations on a missing table fail with NotFoundError
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "present_<mode>"
    When I run ScyllaDB operation "<operation>" on table "missing_<mode>"
    Then the ScyllaDB call should raise NotFoundError

    Examples:
      | mode | operation |
      | syn  | select    |
      | syn  | insert    |
      | syn  | update    |
      | syn  | delete    |
      | syn  | count     |
      | syn  | exists    |

  @needs-scylladb
  Scenario Outline: Invalid CQL and identifiers are translated to ArchiPy errors
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "bad_<mode>"
    When I run ScyllaDB <kind> with CQL "<cql>"
    Then the ScyllaDB call should raise <error>

    Examples:
      | mode | kind    | cql                                           | error                |
      | syn  | execute | SELECT * FROM missing_table_syn               | NotFoundError        |
      | syn  | prepare | SELECT * FROM missing_table_syn               | NotFoundError        |
      | syn  | batch   | INSERT INTO missing_table_syn (id) VALUES (1) | NotFoundError        |
      | syn  | execute | SELECT FROM WHERE                             | InvalidArgumentError |

  @needs-scylladb
  Scenario Outline: Values interpolated into CQL are rejected unless they are non-negative integers
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "inj_<mode>"
    When I run ScyllaDB operation "<operation>" on table "inj_<mode>"
    Then the ScyllaDB call should raise InvalidArgumentError

    Examples:
      | mode | operation                                        |
      | syn  | insert with injected ttl                         |
      | syn  | update with injected ttl                         |
      | syn  | insert with negative ttl                         |
      | syn  | create keyspace with injected replication factor |

  @needs-scylladb
  Scenario: The async adapter factory connects without blocking the loop
    When I create an async ScyllaDB adapter with the factory and check its health
    Then the ScyllaDB adapter should report connected "True" and health "healthy"

  @needs-scylladb
  Scenario Outline: CRUD helpers prepare their statements and reuse them
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "prep_<mode>"
    When I run ScyllaDB operation "insert" on table "prep_<mode>"
    Then the ScyllaDB driver should hold 1 prepared statements
    When I run ScyllaDB operation "select" on table "prep_<mode>"
    And I run ScyllaDB operation "select" on table "prep_<mode>"
    Then the ScyllaDB result should be "alpha"
    And the ScyllaDB driver should hold 2 prepared statements

    Examples:
      | mode |
      | syn  |

  @needs-scylladb
  Scenario Outline: Select honours an optional limit and rejects invalid ones
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "lim_<mode>"
    When I run ScyllaDB operation "select with limit" on table "lim_<mode>"
    Then the ScyllaDB result should be "2"
    When I run ScyllaDB operation "<operation>" on table "lim_<mode>"
    Then the ScyllaDB call should raise InvalidArgumentError

    Examples:
      | mode | operation                  |
      | syn  | select with zero limit     |
      | syn  | select with injected limit |

  Scenario Outline: Driver exceptions are mapped by type
    When I map the ScyllaDB driver exception "<exception>"
    Then the ScyllaDB call should raise <error>

    Examples: Exceptions
      | exception                                      | error                   |
      | OperationTimedOut                              | ConnectionTimeoutError  |
      | ReadTimeout                                    | ConnectionTimeoutError  |
      | Unavailable                                    | ServiceUnavailableError |
      | NoHostAvailable                                | ServiceUnavailableError |
      | AuthenticationFailed                           | InvalidCredentialsError |
      | ProtocolVersionUnsupported                     | ConfigurationError      |
      | ConnectionShutdown                             | NetworkError            |
      | unrelated message about timeout and connection | DatabaseQueryError      |

  Scenario: A driver timeout reports its value
    When I map the ScyllaDB driver exception "OperationTimedOut"
    Then the ScyllaDB error should carry timeout 7

  @needs-scylladb
  Scenario Outline: A missing table error names the table
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "named_<mode>"
    When I run ScyllaDB operation "select" on table "absent_<mode>"
    Then the NotFoundError should name table "absent_<mode>"

    Examples:
      | mode |
      | syn  |

  @needs-scylladb
  Scenario Outline: Batches take a type and statements with bound params
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "batch_<mode>"
    When I run an "<batch_type>" ScyllaDB batch of prepared inserts into "batch_<mode>"
    Then the ScyllaDB call should <outcome>

    Examples:
      | mode | batch_type | outcome                    |
      | syn  | LOGGED     | succeed                    |
      | syn  | UNLOGGED   | succeed                    |
      | syn  | BOGUS      | raise InvalidArgumentError |

  @needs-scylladb
  Scenario Outline: Creating a single replica keyspace logs a warning
    Given a ScyllaDB adapter is configured
    When I create the keyspace "<keyspace>" with replication factor <factor> and capture the adapter log
    Then the adapter log should <expectation> a single replica warning

    Examples:
      | keyspace | factor | expectation |
      | rf_one   | 1      | contain     |
      | rf_two   | 2      | not contain |

  @needs-scylladb
  Scenario Outline: Select returns every page of a multi-page result
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "page_<mode>"
    When I select every row of "page_<mode>" after inserting 25 rows with a fetch size of 7
    Then the ScyllaDB result should be "25"

    Examples:
      | mode |
      | syn  |

  Scenario Outline: Insecure connection settings log a warning
    Given a ScyllaDB adapter is configured
    When I build a ScyllaDB cluster with credentials <credentials>, TLS <tls> and verification <verify> and capture the log
    Then the adapter log should <plain> the plaintext credentials warning
    And the adapter log should <noverify> the disabled verification warning

    Examples: Settings
      | credentials | tls | verify        | plain       | noverify    |
      | set         | off | CERT_REQUIRED | contain     | not contain |
      | set         | on  | CERT_REQUIRED | not contain | not contain |
      | unset       | off | CERT_REQUIRED | not contain | not contain |
      | set         | on  | CERT_NONE     | not contain | contain     |

  @needs-scylladb
  Scenario Outline: An explicit replication factor applies under the default NetworkTopologyStrategy configuration
    Given a ScyllaDB adapter is configured
    When I create the keyspace "<keyspace>" with an explicit replication factor <factor> under the default configuration
    Then the keyspace replication should have factor <factor> in every datacenter

    Examples:
      | keyspace | factor |
      | rf_ex_s1 | 1      |
      | rf_ex_s3 | 3      |

  @needs-scylladb
  Scenario Outline: Connection and protocol failures are mapped, not leaked
    When I run ScyllaDB operation "<operation>" on an adapter whose session raises "<kind>"
    Then the ScyllaDB call should raise <error>

    Examples:
      | operation | kind                       | error              |
      | select    | ConnectionShutdown         | NetworkError       |
      | insert    | OSError                    | NetworkError       |
      | exists    | ProtocolVersionUnsupported | ConfigurationError |

  @needs-scylladb
  Scenario Outline: CRUD helpers follow use_keyspace
    Given a ScyllaDB adapter is configured
    When I write one row to table "ks_t_<mode>" in each of the keyspaces "ks_a_<mode>" and "ks_b_<mode>" with the same helper call
    Then table "ks_t_<mode>" should hold only its own row in each keyspace

    Examples:
      | mode |
      | syn  |

  @needs-scylladb
  Scenario Outline: Prepared statements are cached and executed with bound parameters
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "<table>"
    When I execute a prepared ScyllaDB insert into "<table>" twice
    Then the prepared ScyllaDB statement should have been reused
    And the table "<table>" should contain 2 rows

    Examples:
      | table    |
      | prep_exe |

  @needs-scylladb
  Scenario Outline: Closed adapter reports unhealthy and rejects queries
    Given a ScyllaDB adapter with keyspace "hot_ks" and a users table "life_<mode>"
    When I check the ScyllaDB adapter health
    Then the ScyllaDB adapter should report connected "True" and health "healthy"
    When I read the ScyllaDB pool statistics with monitoring enabled
    Then the ScyllaDB pool statistics should list the connected host
    When I close the ScyllaDB adapter
    And I check the ScyllaDB adapter health
    Then the ScyllaDB adapter should report connected "False" and health "unhealthy"
    When I run ScyllaDB operation "select" on table "life_<mode>"
    Then the ScyllaDB call should raise ServiceUnavailableError

    Examples:
      | mode |
      | syn  |

  @needs-scylladb
  Scenario Outline: Failing probes do not reveal driver errors or hosts
    Given a ScyllaDB adapter is configured
    When I check the health and pool statistics of an adapter whose session fails
    Then the ScyllaDB probe responses should not contain the driver error text

    Examples:
      | mode |
      | syn  |

  Scenario Outline: The default execution profile uses the configured consistency level
    Given a ScyllaDB adapter is configured
    When I build a ScyllaDB cluster with consistency level <level>
    Then the default execution profile should use consistency level <level>

    Examples: Levels
      | level        |
      | ONE          |
      | LOCAL_ONE    |
      | LOCAL_QUORUM |
      | QUORUM       |

  Scenario Outline: The cluster applies the TLS server name
    Given a ScyllaDB adapter is configured
    When I build a ScyllaDB cluster with TLS enabled <enabled> and server name "<server_name>"
    Then the cluster TLS server name should be "<expected_name>"

    Examples: TLS options
      | enabled | server_name | expected_name |
      | no      | db.internal | -             |
      | yes     | -           | -             |
      | yes     | db.internal | db.internal   |

  Scenario Outline: The retry policy never replays non-idempotent statements after a request error
    Given a ScyllaDB adapter is configured
    When I build a ScyllaDB cluster with consistency level ONE
    Then the retry policy should <decision> request errors on the next host for <kind> statements

    Examples: Statements
      | decision | kind           |
      | retry    | idempotent     |
      | rethrow  | non-idempotent |

  Scenario: Unavailable errors are still retried for non-idempotent statements
    Given a ScyllaDB adapter is configured
    When I build a ScyllaDB cluster with consistency level ONE
    Then the retry policy should retry unavailable errors for non-idempotent statements

  Scenario: The cluster applies policies and timeout through the default execution profile
    When I build a ScyllaDB cluster with request timeout 8
    Then the default execution profile should use the configured request timeout and retry policy

  Scenario Outline: The cluster and default profile apply the <profile> resilience settings
    When I build a ScyllaDB cluster with the resilience profile <profile>
    Then the cluster and default profile should reflect the <profile> resilience profile

    Examples: Resilience profiles
      | profile                |
      | driver defaults        |
      | constant reconnect     |
      | exponential reconnect  |
      | heartbeat and timeouts |
      | serial consistency     |
      | speculative execution  |

  Scenario: Reconnection stops after the maximum number of attempts
    Then a constant reconnection schedule limited to 2 attempts should stop retrying after the second delay
