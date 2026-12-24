@unit
Feature: Database driver error classification
  Driver errors are mapped to domain errors by their error code (SQLSTATE, MySQL errno, SQLite name) instead of by
  message text, and the driver detail is logged once when the domain error is raised.
  In ArchiNest the error codes are SQLSTATE, MySQL error name, SQLite name, SQL Server number or Prisma code. Message texts are only classified for driver errors that carry no code, for the pool timeout messages of the pg driver and for the memory limit messages that MySQL-protocol servers report with an errno. ArchiNest maps with classifySqlState in core, mapTypeOrmError and mapPrismaError. It does not classify by the number of a MySQL errno and logs a sanitized statement only at debug level, so those ArchiPy scenarios are not ported: the MySQL family errno scenario, the StarRocks and SQLite rows of the code outline, the adapter handler logging and the logged statements scenario. The statement agreement scenario maps to the runner scenario of the atomic features, and the message fallback scenario applies to driver errors only, while plain exceptions are not classified by text. An unmapped code becomes DatabaseQueryError where ArchiPy reports none. Prisma scenarios assert only class, code and status.

  Scenario Outline: SQLSTATE codes classify to domain errors
    Given the SQLSTATE "<code>"
    When the SQLSTATE is classified
    Then the SQLSTATE class should be "<domain_error>"

    Examples:
      | code         | domain_error               |
      | 40001        | DatabaseSerializationError |
      | 40P01        | DatabaseDeadlockError      |
      | 57014        | DatabaseTimeoutError       |
      | 55P03        | DatabaseTimeoutError       |
      | 23505        | DatabaseConstraintError    |
      | 23503        | DatabaseConstraintError    |
      | 23502        | DatabaseIntegrityError     |
      | 23514        | DatabaseIntegrityError     |
      | 23P01        | DatabaseIntegrityError     |
      | 08006        | DatabaseConnectionError    |
      | 08001        | DatabaseConnectionError    |
      | 57P01        | DatabaseConnectionError    |
      | 53300        | DatabaseResourceExhaustedError |
      | 22001        | DatabaseQueryError         |
      | 22P02        | DatabaseQueryError         |
      | ECONNREFUSED | DatabaseConnectionError    |
      | ETIMEDOUT    | DatabaseConnectionError    |
      | 42703        | none                       |
      | 53200        | DatabaseResourceExhaustedError |
      | 40003        | DatabaseUnknownOutcomeError |

  Scenario Outline: Driver error codes map to domain errors
    Given a "<family>" driver error with code "<code>" and message "<message>"
    When the driver error is classified
    Then the domain error should be "<domain_error>"

    Examples:
      | family   | code                      | message                                      | domain_error               |
      | postgres | 40001                     | could not serialize access                   | DatabaseSerializationError |
      | postgres | 40P01                     | deadlock detected                            | DatabaseDeadlockError      |
      | postgres | 57014                     | canceling statement due to statement timeout | DatabaseTimeoutError       |
      | postgres | 23505                     | duplicate key value                          | DatabaseConstraintError    |
      | postgres | 23502                     | null value in column                         | DatabaseIntegrityError     |
      | postgres | 08006                     | connection failure                           | DatabaseConnectionError    |
      | postgres | 22P02                     | invalid input syntax                         | DatabaseQueryError         |
      | postgres | 42703                     | column does not exist                        | DatabaseQueryError         |
      | mysql    | ER_LOCK_DEADLOCK          | Deadlock found                               | DatabaseDeadlockError      |
      | mysql    | ER_LOCK_WAIT_TIMEOUT      | Lock wait timeout exceeded                   | DatabaseTimeoutError       |
      | mysql    | ER_DUP_ENTRY              | Duplicate entry                              | DatabaseConstraintError    |
      | mysql    | ER_NO_REFERENCED_ROW_2    | Cannot add or update a child row             | DatabaseConstraintError    |
      | mysql    | ER_BAD_NULL_ERROR         | Column cannot be null                        | DatabaseIntegrityError     |
      | mysql    | ER_DATA_TOO_LONG          | Data too long for column                     | DatabaseQueryError         |
      | sqlite   | SQLITE_BUSY               | database is locked                           | DatabaseDeadlockError      |
      | sqlite   | SQLITE_CONSTRAINT_UNIQUE  | UNIQUE constraint failed                     | DatabaseConstraintError    |
      | sqlite   | SQLITE_CONSTRAINT_NOTNULL | NOT NULL constraint failed                   | DatabaseIntegrityError     |

  Scenario Outline: SQL Server errors are classified by their error number
    Given a SQL Server driver error with number <number>
    When the driver error is classified
    Then the domain error should be "<domain_error>"

    Examples:
      | number | domain_error            |
      | 2627   | DatabaseConstraintError |
      | 547    | DatabaseConstraintError |
      | 515    | DatabaseIntegrityError  |
      | 1205   | DatabaseDeadlockError   |
      | 1222   | DatabaseTimeoutError    |
      | 9999   | DatabaseQueryError      |

  Scenario: The driver error code is read from the cause of an adapted driver error
    Given an adapted driver error whose cause has SQLSTATE "40001"
    When the driver error is classified
    Then the domain error should be "DatabaseSerializationError"

  Scenario: A failed query without a driver error is a query error
    Given a TypeORM query failure without a driver error
    When the driver error is classified
    Then the domain error should be "DatabaseQueryError"

  Scenario Outline: Network errors that are not wrapped by TypeORM are connection errors
    Given a bare network error with code "<code>"
    When the driver error is classified
    Then the domain error should be "DatabaseConnectionError"

    Examples:
      | code         |
      | ECONNREFUSED |
      | ECONNRESET   |
      | ETIMEDOUT    |
      | ENOTFOUND    |

  Scenario: A connection that the pg pool cannot hand out in time is a timeout
    Given a plain exception with message "timeout exceeded when trying to connect"
    When the driver error is classified
    Then the domain error should be "DatabaseTimeoutError"

  Scenario Outline: A lost pg connection is a connection error
    Given a plain exception with message "<message>"
    When the driver error is classified
    Then the domain error should be "DatabaseConnectionError"

    Examples:
      | message                                 |
      | Connection terminated unexpectedly      |

  Scenario: Plain exceptions are not classified by text
    Given a plain exception with message "deadlock detected"
    When the driver error is classified
    Then the domain error should be "DatabaseQueryError"

  Scenario Outline: A driver error without a code is classified by its message
    Given a failed query with message "<message>" and no error code
    When the driver error is classified
    Then the domain error should be "<domain_error>"

    Examples:
      | message                       | domain_error              |
      | database is locked            | DatabaseDeadlockError     |
      | statement timeout             | DatabaseTimeoutError      |
      | integrity check failed        | DatabaseIntegrityError    |
      | constraint failed             | DatabaseConstraintError   |
      | connection lost               | DatabaseConnectionError   |
      | current transaction is closed | DatabaseTransactionError  |
      | something else                | DatabaseQueryError        |

  Scenario: A missing entity is a not found error
    Given a TypeORM entity not found error
    When the driver error is classified
    Then the domain error should be "NotFoundError"
    And the error status should be 404

  Scenario: A domain error passes through the mapper unchanged
    Given a domain error NotFoundError
    When the driver error is classified
    Then the mapper should return the same error

  Scenario: The original driver error is kept as the cause and its message is hidden
    Given a "postgres" driver error with code "23505" and message "duplicate key value violates unique constraint secret_idx"
    When the driver error is classified
    Then the domain error should be "DatabaseConstraintError"
    And the original driver error should be its cause
    And the error message should be the default message of DatabaseConstraintError

  Scenario: TypeORM constraint errors report the constraint and table
    Given a "postgres" driver error with code "23505" and message "duplicate key value"
    And the driver error names the constraint "users_email_key" on the table "users"
    When the driver error is classified
    Then the domain error should be "DatabaseConstraintError"
    And the error details should name the constraint "users_email_key" and the table "users"

  Scenario: Connection errors carry no details
    Given a "postgres" driver error with code "08006" and message "connection failure"
    And the driver error names the constraint "users_email_key" on the table "users"
    When the driver error is classified
    Then the domain error should be "DatabaseConnectionError"
    And the error should carry no details

  Scenario Outline: Database errors are recognised by the TypeORM mapper only when they come from a driver
    Given <input>
    When the error is tested with isDatabaseError
    Then the database error test should be <outcome>

    Examples:
      | input                                                               | outcome |
      | a "postgres" driver error with code "23505" and message "duplicate" | true    |
      | a TypeORM entity not found error                                    | true    |
      | a plain exception with message "boom"                               | false   |
      | a domain error NotFoundError                                        | false   |

  Scenario Outline: Prisma errors map to domain errors
    Given a Prisma "<kind>" error with code "<code>"
    When the Prisma error is mapped
    Then the operation should fail with <domain_error>
    And the error code should be "<error_code>"
    And the error status should be <status>

    Examples:
      | kind                            | code  | domain_error               | error_code                   | status |
      | PrismaClientKnownRequestError   | P2002 | DatabaseConstraintError    | DATABASE_CONSTRAINT_ERROR    | 409    |
      | PrismaClientKnownRequestError   | P2003 | DatabaseConstraintError    | DATABASE_CONSTRAINT_ERROR    | 409    |
      | PrismaClientKnownRequestError   | P2011 | DatabaseIntegrityError     | DATABASE_INTEGRITY_ERROR     | 409    |
      | PrismaClientKnownRequestError   | P2025 | NotFoundError              | NOT_FOUND                    | 404    |
      | PrismaClientKnownRequestError   | P2034 | DatabaseSerializationError | DATABASE_SERIALIZATION_ERROR | 409    |
      | PrismaClientKnownRequestError   | P2024 | DatabaseTimeoutError       | DATABASE_TIMEOUT_ERROR       | 408    |
      | PrismaClientKnownRequestError   | P1001 | DatabaseConnectionError    | DATABASE_CONNECTION_ERROR    | 503    |
      | PrismaClientKnownRequestError   | P1008 | DatabaseTimeoutError       | DATABASE_TIMEOUT_ERROR       | 408    |
      | PrismaClientKnownRequestError   | P2999 | DatabaseQueryError         | DATABASE_QUERY_ERROR         | 500    |
      | PrismaClientInitializationError | none  | DatabaseConnectionError    | DATABASE_CONNECTION_ERROR    | 503    |
      | PrismaClientValidationError     | none  | InvalidArgumentError       | INVALID_ARGUMENT             | 400    |
      | PrismaClientUnknownRequestError | none  | DatabaseQueryError         | DATABASE_QUERY_ERROR         | 500    |
      | PrismaClientRustPanicError      | none  | DatabaseQueryError         | DATABASE_QUERY_ERROR         | 500    |

  Scenario Outline: A Prisma request error with an unlisted code is classified by the SQLSTATE of the driver adapter
    Given a Prisma "PrismaClientKnownRequestError" error with code "P2010" and the driver adapter SQLSTATE "<state>"
    When the Prisma error is mapped
    Then the operation should fail with <domain_error>

    Examples:
      | state | domain_error               |
      | 23505 | DatabaseConstraintError    |
      | 23502 | DatabaseIntegrityError     |
      | 22P02 | DatabaseQueryError         |
      | 40001 | DatabaseSerializationError |
      | 40P01 | DatabaseDeadlockError      |
      | 57014 | DatabaseTimeoutError       |
      | 08006 | DatabaseConnectionError    |
      | 42601 | DatabaseQueryError         |

  Scenario: A listed Prisma code wins over the driver adapter SQLSTATE
    Given a Prisma "PrismaClientKnownRequestError" error with code "P2025" and the driver adapter SQLSTATE "23505"
    When the Prisma error is mapped
    Then the operation should fail with NotFoundError

  Scenario: The Prisma error is kept as the cause and its message is hidden
    Given a Prisma "PrismaClientKnownRequestError" error with code "P2002"
    When the Prisma error is mapped
    Then the operation should fail with DatabaseConstraintError
    And the original Prisma error should be its cause
    And the error message should be the default message of DatabaseConstraintError

  Scenario Outline: Prisma errors are recognised by name
    Given <input>
    When the error is tested with isPrismaError
    Then the Prisma error test should be <outcome>

    Examples:
      | input                                                            | outcome |
      | a Prisma "PrismaClientKnownRequestError" error with code "P2002" | true    |
      | a plain exception with message "boom"                            | false   |
      | a domain error NotFoundError                                     | false   |

  Scenario: Anything that is not a Prisma error is a query error with the cause
    Given a plain exception with message "boom"
    When the Prisma error is mapped
    Then the operation should fail with DatabaseQueryError
    And the original Prisma error should be its cause

  Scenario: A domain error passes through the Prisma mapper unchanged
    Given a domain error NotFoundError
    When the Prisma error is mapped
    Then the mapper should return the same error

  Scenario Outline: Classified errors can still be caught as DatabaseQueryError
    Given the <domain_error> type
    Then it should be a subclass of DatabaseQueryError

    Examples:
      | domain_error                   |
      | DatabaseConnectionError        |
      | DatabaseTimeoutError           |
      | DatabaseConstraintError        |
      | DatabaseIntegrityError         |
      | DatabaseDeadlockError          |
      | DatabaseSerializationError     |
      | DatabaseResourceExhaustedError |
      | DatabaseUnknownOutcomeError    |

  Scenario Outline: Database errors carry their HTTP status
    Given the <domain_error> type
    Then the error status should be <status>

    Examples:
      | domain_error                   | status |
      | DatabaseConnectionError        | 503    |
      | DatabaseTimeoutError           | 408    |
      | DatabaseConstraintError        | 409    |
      | DatabaseIntegrityError         | 409    |
      | DatabaseDeadlockError          | 409    |
      | DatabaseSerializationError     | 409    |
      | DatabaseResourceExhaustedError | 503    |
      | DatabaseQueryError             | 500    |

  Scenario Outline: Only transient database errors are marked retryable
    Given the <domain_error> type
    Then its retryable flag should be <retryable>

    Examples:
      | domain_error                   | retryable |
      | DatabaseSerializationError     | true      |
      | DatabaseDeadlockError          | true      |
      | DatabaseResourceExhaustedError | true      |
      | DatabaseUnknownOutcomeError    | false     |
      | DatabaseConstraintError        | false     |
      | DatabaseQueryError             | false     |

  Scenario: Resource exhaustion maps to HTTP 503 and gRPC RESOURCE_EXHAUSTED
    Given the DatabaseResourceExhaustedError type
    Then its HTTP status should be 503 and its gRPC status should be 8
