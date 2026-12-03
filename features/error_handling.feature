@unit
Feature: Error Handling
  Mirrors ArchiPy error_handling.feature. ArchiNest errors are classes with a static code, HTTP status and default message, a runtime details record and an optional cause. A DomainExceptionFilter turns them into a stable JSON body of statusCode, code, message and optional details, and server errors never expose their message or details. The FastAPI scenarios are ported to a real NestJS HTTP application, so "FastAPI handles custom BaseError exceptions" becomes "NestJS handles custom BaseError exceptions". A plain Error is left to Nest and answers 500 without a code.
  Not applicable from ArchiPy: the FastAPI error message localization outline and the English and Persian message checks (ArchiNest has no Persian messages), the FastAPI validation errors from Pydantic and the rejected input echo scenarios (ArchiNest has no Pydantic request validation), the captured error log scenario for unexpected exceptions, the phone number, email and national code validation outline (its error types are rows of "NestJS handles custom BaseError exceptions", without languages), and every gRPC scenario (sync and async handlers, INVALID_ARGUMENT mapping, the internal flag, additional data serialization, trailing metadata and message verification, and the gRPC status checks), because ArchiNest has no gRPC server or status codes.
  The filter scenarios of the former domain_exception_filter.feature follow the scenarios mirrored from ArchiPy: the error body, the stable reply of the filter over a fake HTTP adapter and the answers of a Nest application. A plain Error thrown by a route is covered by "NestJS handles unexpected exceptions".

  Background:
    Given a NestJS test application

  @unit
  Scenario Outline: Verify error message type details
    Given an error type "<error_class>"
    Then the error code should be "<expected_code>"
    And the default message should be "<expected_message>"

    Examples:
      | error_class              | expected_code         | expected_message                     |
      | InvalidPhoneNumberError  | INVALID_PHONE         | Invalid Iranian phone number         |
      | NotFoundError            | NOT_FOUND             | Requested resource not found         |
      | TokenExpiredError        | TOKEN_EXPIRED         | Authentication token has expired     |
      | InvalidEmailError        | INVALID_EMAIL         | Invalid email format                 |
      | InvalidNationalCodeError | INVALID_NATIONAL_CODE | Invalid national code format         |
      | AlreadyExistsError       | ALREADY_EXISTS        | Resource already exists              |
      | PermissionDeniedError    | PERMISSION_DENIED     | Permission denied for this operation |
      | RateLimitExceededError   | RATE_LIMIT_EXCEEDED   | Rate limit has been exceeded         |

  @unit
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

  @unit
  Scenario: Create an error detail
    Given an error with code "ERR001", message "Invalid data" and details
      | field | email |
    When an error detail is created
    Then the error code should be "ERR001"
    And the response body should contain code "ERR001"
    And the response body should contain message "Invalid data"

  @unit
  Scenario: Capture an error
    Given a raised error "TypeError" with message "Something went wrong"
    When the error is captured
    Then it should carry the message "Something went wrong"

  @unit
  Scenario: Wrap an error as a cause
    Given a raised error "TypeError" with message "Something went wrong"
    When the error is wrapped as the cause of a DatabaseQueryError
    Then the wrapped error should keep the original as its cause

  @unit
  Scenario: Public error constructors stay inspectable at runtime
    When I inspect constructors of public BaseError subclasses
    Then all public error classes should construct with a code, a status and a message

  @unit
  Scenario: Every error class is an instance of BaseError and of Error
    When I inspect constructors of public BaseError subclasses
    Then all constructed errors should be instances of BaseError and Error

  @unit
  Scenario Outline: The <child> error is a kind of <parent>
    Given an error type "<child>"
    Then the operation should fail with an error that is a <parent>

    Examples:
      | child                   | parent                |
      | InvalidCredentialsError | UnauthenticatedError  |
      | AccountLockedError      | PermissionDeniedError |
      | InvalidEmailError       | InvalidArgumentError  |
      | InvalidPasswordError    | InvalidArgumentError  |
      | DatabaseConstraintError | DatabaseQueryError    |
      | DatabaseQueryError      | DatabaseError         |
      | CacheMissError          | CacheError            |

  @nestjs
  Scenario Outline: NestJS handles custom BaseError exceptions
    When an endpoint raises "<error_type>" error
    Then the response should have HTTP status code <http_status>
    And the response should contain error code "<error_code>"
    And the response should contain message "<expected_message>"
    And the response JSON should have the keys "statusCode", "code" and "message"

    Examples:
      | error_type               | http_status | error_code                | expected_message                     |
      | InvalidPhoneNumberError  | 400         | INVALID_PHONE             | Invalid Iranian phone number         |
      | InvalidNationalCodeError | 400         | INVALID_NATIONAL_CODE     | Invalid national code format         |
      | InvalidEmailError        | 400         | INVALID_EMAIL             | Invalid email format                 |
      | NotFoundError            | 404         | NOT_FOUND                 | Requested resource not found         |
      | AlreadyExistsError       | 409         | ALREADY_EXISTS            | Resource already exists              |
      | TokenExpiredError        | 401         | TOKEN_EXPIRED             | Authentication token has expired     |
      | PermissionDeniedError    | 403         | PERMISSION_DENIED         | Permission denied for this operation |
      | RateLimitExceededError   | 429         | RATE_LIMIT_EXCEEDED       | Rate limit has been exceeded         |
      | DatabaseConstraintError  | 409         | DATABASE_CONSTRAINT_ERROR | Database constraint violation        |

  @nestjs
  Scenario: NestJS error with additional data
    When an endpoint raises "NotFoundError" error with the reference "order-17"
    Then the response should have HTTP status code 404
    And the response details should contain the reference "order-17"

  @nestjs
  Scenario: NestJS validation errors list the unmet password requirements
    When an endpoint raises "InvalidPasswordError" error with the reference "ignored"
    Then the response should have HTTP status code 400
    And the response details should list the requirement "a digit"

  @nestjs
  Scenario Outline: NestJS hides the message and details of server errors
    When an endpoint raises "<error_type>" error with the reference "internal-secret"
    Then the response should have HTTP status code <http_status>
    And the response should contain message "Internal server error"
    And the response should not contain details
    And the response text should not contain "internal-secret"

    Examples:
      | error_type              | http_status |
      | InternalError           | 500         |
      | DatabaseError           | 500         |
      | StorageError            | 500         |
      | ServiceUnavailableError | 503         |

  @nestjs
  Scenario: NestJS handles unexpected exceptions
    When an endpoint raises an unexpected plain exception
    Then the response should have HTTP status code 500
    And the response text should not contain "internal secret detail"
    And the response should not contain an error code

  @nestjs
  Scenario Outline: NestJS error response format verification
    Given an error type "<error_class>"
    When the error is converted to a response body
    Then the response body should contain code "<code>"
    And the response body status should be <http_status>

    Examples:
      | error_class       | code           | http_status |
      | NotFoundError     | NOT_FOUND      | 404         |
      | InvalidEmailError | INVALID_EMAIL  | 400         |
      | InternalError     | INTERNAL_ERROR | 500         |

  @unit
  Scenario: A custom error code replaces the default one
    Given an error with code "USER_ALREADY_EXISTS", message "Resource already exists" and details
      | email | a@b.c |
    When an error detail is created
    Then the error code should be "USER_ALREADY_EXISTS"
    And the response body should contain code "USER_ALREADY_EXISTS"

  @unit
  Scenario: Rate limit errors expose the retry delay
    When a RateLimitExceededError is created with a retry delay of 30 seconds
    Then the error should expose a retry delay of 30 seconds

  @unit
  Scenario Outline: The body of a <error> is built from the error
    When the error body of a <error> with message "<message>" and details <details> is built
    Then the body status is <status>
    And the body code is "<code>"
    And the body message is "<expected_message>"
    And the body details are <expected_details>

    Examples: Error bodies
      | error                 | message                      | details            | status | code              | expected_message             | expected_details  |
      | NotFoundError         | Requested resource not found | none               | 404    | NOT_FOUND         | Requested resource not found | absent            |
      | AlreadyExistsError    | Resource already exists      | {"email":"a@b.c"}  | 409    | ALREADY_EXISTS    | Resource already exists      | {"email":"a@b.c"} |
      | InvalidArgumentError  | bad input                    | {"field":"x"}      | 400    | INVALID_ARGUMENT  | bad input                    | {"field":"x"}     |
      | PermissionDeniedError | no access                    | none               | 403    | PERMISSION_DENIED | no access                    | absent            |
      | InternalError         | connection refused to a db   | {"sql":"select 1"} | 500    | INTERNAL_ERROR    | Internal server error        | absent            |
      | BadGatewayError       | upstream said no             | {"upstream":"x"}   | 502    | BAD_GATEWAY       | Internal server error        | absent            |

  @unit
  Scenario: The filter replies with the stable body and the error status
    Given a filter over a fake HTTP adapter
    When the filter catches an AlreadyExistsError with details {"email":"a@b.c"} and code "USER_ALREADY_EXISTS"
    Then the adapter replied once with status 409
    And the reply body is {"statusCode":409,"code":"USER_ALREADY_EXISTS","message":"Resource already exists","details":{"email":"a@b.c"}}

  @unit
  Scenario: The filter omits details when the error carries none
    Given a filter over a fake HTTP adapter
    When the filter catches a NotFoundError without details
    Then the reply body is {"statusCode":404,"code":"NOT_FOUND","message":"Requested resource not found"}

  @unit
  Scenario: The filter never leaks a server error
    Given a filter over a fake HTTP adapter
    When the filter catches an InternalError with the message "connection refused to a database" and details {"sql":"select 1"}
    Then the reply body is {"statusCode":500,"code":"INTERNAL_ERROR","message":"Internal server error"}

  @unit
  Scenario: A custom error code replaces the default one in the error body
    When the error body of a AlreadyExistsError with code "USER_ALREADY_EXISTS" is built
    Then the body code is "USER_ALREADY_EXISTS"
    And the body status is 409

  @nestjs
  Scenario Outline: NestJS answers <error> with status <status> and the details of client errors
    Given a Nest application whose route throws a <error> with details <details>
    When the client requests the route
    Then the HTTP status is <status>
    And the HTTP body has code "<code>"
    And the HTTP body details are <expected_details>

    Examples: HTTP answers
      | error                | details            | status | code             | expected_details  |
      | NotFoundError        | none               | 404    | NOT_FOUND        | absent            |
      | AlreadyExistsError   | {"email":"a@b.c"}  | 409    | ALREADY_EXISTS   | {"email":"a@b.c"} |
      | InvalidArgumentError | {"field":"x"}      | 400    | INVALID_ARGUMENT | {"field":"x"}     |
      | InternalError        | {"sql":"select 1"} | 500    | INTERNAL_ERROR   | absent            |
