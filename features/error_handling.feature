Feature: Error Handling
  Mirrors ArchiPy error_handling.feature. ArchiNest errors are classes with a static code, HTTP status and default message, a runtime details record and an optional cause. A DomainExceptionFilter turns them into a stable JSON body of statusCode, code, message and optional details, and server errors never expose their message or details. There are no Persian messages, no gRPC status codes and no gRPC server, so the ArchiPy scenarios about localisation and gRPC are not ported, and the FastAPI scenarios are ported to a real Nest HTTP application. A plain Error is left to Nest and answers 500 without a code.
  Not applicable from ArchiPy: the FastAPI error message localization outline (no Persian messages), the FastAPI validation scenarios for phone number, email and national code (ArchiNest has no such validators), and every gRPC scenario (sync and async handlers, INVALID_ARGUMENT mapping, the internal flag, additional data serialization, trailing metadata and message verification), because ArchiNest has no gRPC server or status codes.

  Scenario Outline: Verify error message type details
    Given an error type "<error_class>"
    Then the error code should be "<expected_code>"
    And the default message should be "<expected_message>"

    Examples:
      | error_class            | expected_code      | expected_message                    |
      | InvalidPhoneNumberError | INVALID_PHONE      | Invalid Iranian phone number        |
      | NotFoundError          | NOT_FOUND          | Requested resource not found        |
      | TokenExpiredError      | TOKEN_EXPIRED      | Authentication token has expired    |
      | InvalidEmailError      | INVALID_EMAIL      | Invalid email format                |
      | InvalidNationalCodeError | INVALID_NATIONAL_CODE | Invalid national code format    |
      | AlreadyExistsError     | ALREADY_EXISTS     | Resource already exists             |
      | PermissionDeniedError  | PERMISSION_DENIED  | Permission denied for this operation |
      | RateLimitExceededError | RATE_LIMIT_EXCEEDED | Rate limit has been exceeded       |

  Scenario Outline: Verify HTTP status codes in error messages
    Given an error type "<error_class>"
    Then the error status should be <http_status>

    Examples:
      | error_class             | http_status |
      | InvalidPhoneNumberError | 400         |
      | NotFoundError           | 404         |
      | TokenExpiredError       | 401         |
      | PermissionDeniedError   | 403         |
      | ConflictError           | 409         |
      | FailedPreconditionError | 412         |
      | InsufficientFundsError  | 402         |
      | RateLimitExceededError  | 429         |
      | BadGatewayError         | 502         |
      | MaintenanceModeError    | 503         |
      | GatewayTimeoutError     | 504         |
      | InternalError           | 500         |

  Scenario: Create an error detail
    Given an error with code "ERR001", message "Invalid data" and details
      | field | email |
    When an error detail is created
    Then the error code should be "ERR001"
    And the response body should contain code "ERR001"
    And the response body should contain message "Invalid data"

  Scenario: Capture an error
    Given a raised error "TypeError" with message "Something went wrong"
    When the error is captured
    Then it should carry the message "Something went wrong"

  Scenario: Wrap an error as a cause
    Given a raised error "TypeError" with message "Something went wrong"
    When the error is wrapped as the cause of a DatabaseQueryError
    Then the wrapped error should keep the original as its cause

  Scenario: Public error constructors stay inspectable at runtime
    When I inspect constructors of public BaseError subclasses
    Then all public error classes should construct with a code, a status and a message

  Scenario: Every error class is an instance of BaseError and of Error
    When I inspect constructors of public BaseError subclasses
    Then all constructed errors should be instances of BaseError and Error

  Scenario Outline: The <child> error is a kind of <parent>
    Given an error type "<child>"
    Then the operation should fail with an error that is a <parent>

    Examples:
      | child                   | parent               |
      | InvalidCredentialsError | UnauthenticatedError |
      | AccountLockedError      | PermissionDeniedError |
      | InvalidEmailError       | InvalidArgumentError |
      | InvalidPasswordError    | InvalidArgumentError |
      | DatabaseConstraintError | DatabaseQueryError   |
      | DatabaseQueryError      | DatabaseError        |
      | CacheMissError          | CacheError           |

  Scenario Outline: HTTP handles custom BaseError exceptions
    Given a Nest application with the domain exception filter
    When an endpoint raises "<error_type>" error
    Then the response should have HTTP status code <http_status>
    And the response should contain error code "<error_code>"
    And the response should contain message "<expected_message>"
    And the response JSON should have the keys "statusCode", "code" and "message"

    Examples:
      | error_type              | http_status | error_code            | expected_message                 |
      | InvalidPhoneNumberError | 400         | INVALID_PHONE         | Invalid Iranian phone number     |
      | InvalidNationalCodeError | 400        | INVALID_NATIONAL_CODE | Invalid national code format     |
      | InvalidEmailError       | 400         | INVALID_EMAIL         | Invalid email format             |
      | NotFoundError           | 404         | NOT_FOUND             | Requested resource not found     |
      | AlreadyExistsError      | 409         | ALREADY_EXISTS        | Resource already exists          |
      | TokenExpiredError       | 401         | TOKEN_EXPIRED         | Authentication token has expired |
      | PermissionDeniedError   | 403         | PERMISSION_DENIED     | Permission denied for this operation |
      | RateLimitExceededError  | 429         | RATE_LIMIT_EXCEEDED   | Rate limit has been exceeded     |
      | DatabaseConstraintError | 409         | DATABASE_CONSTRAINT_ERROR | Database constraint violation |

  Scenario: HTTP error with additional data
    Given a Nest application with the domain exception filter
    When an endpoint raises "NotFoundError" error with the reference "order-17"
    Then the response should have HTTP status code 404
    And the response details should contain the reference "order-17"

  Scenario: HTTP validation errors list the unmet password requirements
    Given a Nest application with the domain exception filter
    When an endpoint raises "InvalidPasswordError" error with the reference "ignored"
    Then the response should have HTTP status code 400
    And the response details should list the requirement "a digit"

  Scenario Outline: HTTP hides the message and details of server errors
    Given a Nest application with the domain exception filter
    When an endpoint raises "<error_type>" error with the reference "internal-secret"
    Then the response should have HTTP status code <http_status>
    And the response should contain message "Internal server error"
    And the response should not contain details
    And the response text should not contain "internal-secret"

    Examples:
      | error_type         | http_status |
      | InternalError      | 500         |
      | DatabaseError      | 500         |
      | StorageError       | 500         |
      | ServiceUnavailableError | 503    |

  Scenario: HTTP handles unexpected exceptions
    Given a Nest application with the domain exception filter
    When an endpoint raises an unexpected plain exception
    Then the response should have HTTP status code 500
    And the response text should not contain "internal secret detail"
    And the response should not contain an error code

  Scenario Outline: Error response body format verification
    Given an error type "<error_class>"
    When the error is converted to a response body
    Then the response body should contain code "<code>"
    And the response body status should be <http_status>

    Examples:
      | error_class       | code          | http_status |
      | NotFoundError     | NOT_FOUND     | 404         |
      | InvalidEmailError | INVALID_EMAIL | 400         |
      | InternalError     | INTERNAL_ERROR | 500        |

  Scenario: A custom error code replaces the default one
    Given an error with code "USER_ALREADY_EXISTS", message "Resource already exists" and details
      | email | a@b.c |
    When an error detail is created
    Then the error code should be "USER_ALREADY_EXISTS"
    And the response body should contain code "USER_ALREADY_EXISTS"

  Scenario: Rate limit errors expose the retry delay
    When a RateLimitExceededError is created with a retry delay of 30 seconds
    Then the error should expose a retry delay of 30 seconds
