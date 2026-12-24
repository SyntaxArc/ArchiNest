@unit
Feature: Error Handling
  Mirrors ArchiPy error_handling.feature. ArchiNest errors are classes with a static code, HTTP status and default message, a runtime details record and an optional cause. Persian messages are not stored on the errors: an exception filter translates them from a catalogue keyed by error code. A DomainExceptionFilter answers BaseError with a stable JSON body of statusCode, code, message and optional details, an ApplicationExceptionFilter also captures errors and answers anything unexpected as UNKNOWN_ERROR, and server errors never expose their message or details. The FastAPI scenarios are ported to a real NestJS HTTP application, so "FastAPI handles custom BaseError exceptions" becomes "NestJS handles custom BaseError exceptions", and the Pydantic validation scenarios use a ValidationPipe with class-validator.
  The gRPC scenarios run a real in-process Nest gRPC server with the GrpcExceptionFilter, and each pair of sync and async ArchiPy scenarios becomes one. As over HTTP, server errors send only the catalogue message and no additional data, so the two abort serialisation scenarios use a client error (status 5) where ArchiPy uses an internal one.
  The filter scenarios of the former domain_exception_filter.feature follow the scenarios mirrored from ArchiPy: the error body, the stable reply of the filter over a fake HTTP adapter and the answers of a Nest application.

  Background:
    Given a NestJS test application

  @unit
  Scenario Outline: Verify error message type details
    Given an error type "<error_class>"
    Then the error code should be "<expected_code>"
    And the English message should be "<expected_message_en>"
    And the Persian message should be "<expected_message_fa>"

    Examples:
      | error_class              | expected_code         | expected_message_en                  | expected_message_fa                   |
      | InvalidPhoneNumberError  | INVALID_PHONE         | Invalid Iranian phone number         | شماره تلفن همراه ایران نامعتبر است    |
      | NotFoundError            | NOT_FOUND             | Requested resource not found         | منبع درخواستی یافت نشد                |
      | TokenExpiredError        | TOKEN_EXPIRED         | Authentication token has expired     | توکن احراز هویت منقضی شده است.        |
      | InvalidEmailError        | INVALID_EMAIL         | Invalid email format                 | فرمت ایمیل نامعتبر است                |
      | InvalidNationalCodeError | INVALID_NATIONAL_CODE | Invalid national code format         | فرمت کد ملی وارد شده اشتباه است       |
      | AlreadyExistsError       | ALREADY_EXISTS        | Resource already exists              | منبع از قبل موجود است                 |
      | PermissionDeniedError    | PERMISSION_DENIED     | Permission denied for this operation | دسترسی برای انجام این عملیات وجود ندارد. |
      | RateLimitExceededError   | RATE_LIMIT_EXCEEDED   | Rate limit has been exceeded         | محدودیت نرخ درخواست به پایان رسیده است |

  @unit
  Scenario Outline: The message of <error_class> names the value it is about
    Given an error type "<error_class>" about the <detail> "<value>"
    Then the English message should be "<expected_message_en>"
    And the Persian message should be "<expected_message_fa>"

    Examples:
      | error_class             | detail       | value       | expected_message_en                       | expected_message_fa                             |
      | InvalidPhoneNumberError | phoneNumber  | 09123456789 | Invalid Iranian phone number: 09123456789 | شماره تلفن همراه ایران نامعتبر است: ۰۹۱۲۳۴۵۶۷۸۹ |
      | NotFoundError           | resourceType | user        | Requested resource not found: user        | منبع درخواستی یافت نشد: user                    |
      | InvalidEmailError       | email        | nope        | Invalid email format: nope                | فرمت ایمیل نامعتبر است: nope                    |
      | InvalidArgumentError    | argument     | page        | Invalid argument provided: page           | پارامتر ورودی نامعتبر است: page                 |

  @unit
  Scenario Outline: Verify HTTP and gRPC status codes in error messages
    Given an error type "<error_class>"
    Then the error status should be <http_status>
    And the gRPC status should be <grpc_status>

    Examples:
      | error_class             | http_status | grpc_status |
      | InvalidPhoneNumberError | 400         | 3           |
      | NotFoundError           | 404         | 5           |
      | TokenExpiredError       | 401         | 16          |
      | PermissionDeniedError   | 403         | 7           |
      | ConflictError           | 409         | 10          |
      | FailedPreconditionError | 412         | 9           |
      | InsufficientFundsError  | 402         | 9           |
      | RateLimitExceededError  | 429         | 8           |
      | BadGatewayError         | 502         | 14          |
      | MaintenanceModeError    | 503         | 14          |
      | GatewayTimeoutError     | 504         | 4           |
      | InternalError           | 500         | 13          |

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
    Then it should be logged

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
  Scenario Outline: NestJS handles validation errors from class-validator
    When an endpoint receives invalid request data "<invalid_data_description>"
    Then the response should have HTTP status code 422
    And the response should contain error code "VALIDATION_ERROR"
    And the response detail should contain "field"

    Examples:
      | invalid_data_description |
      | missing required field   |
      | invalid field type       |
      | out of range value       |

  @nestjs
  Scenario: NestJS handles unexpected exceptions
    When an endpoint raises an unexpected plain exception
    Then the response should have HTTP status code 500
    And the response should contain error code "UNKNOWN_ERROR"
    And the response text should not contain "internal secret detail"

  @nestjs
  Scenario: NestJS validation errors do not echo the rejected input
    When an endpoint receives invalid request data "invalid field type"
    Then the response should have HTTP status code 422
    And the response text should not contain "not_a_number"

  @nestjs
  Scenario: NestJS unexpected exceptions are logged with the real cause and hidden from the client
    When an endpoint raises an unexpected plain exception while errors are captured
    Then the response should have HTTP status code 500
    And the response text should not contain "internal secret detail"
    And the captured error log should hold a "Error" with message "internal secret detail"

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

  @nestjs
  Scenario Outline: NestJS error message localization
    When an endpoint raises "<error_type>" error with language "<lang>"
    Then the response message should be in "<lang>" language
    And the message should match the expected "<lang>" message

    Examples:
      | error_type           | lang |
      | NotFoundError        | EN   |
      | NotFoundError        | FA   |
      | InvalidArgumentError | EN   |
      | InvalidArgumentError | FA   |

  @nestjs @validation
  Scenario Outline: NestJS handles validation errors for phone number, email, and national code
    When an endpoint raises "<error_type>" validation error with value "<invalid_value>" in language "<lang>"
    Then the response should have HTTP status code 400
    And the response should contain error code "<error_code>"
    And the response message should contain "<expected_message_part>"

    Examples:
      | error_type               | invalid_value | error_code            | expected_message_part | lang |
      | InvalidPhoneNumberError  | 08123456789   | INVALID_PHONE         | Invalid Iranian phone | EN   |
      | InvalidPhoneNumberError  | 08123456789   | INVALID_PHONE         | شماره تلفن همراه      | FA   |
      | InvalidEmailError        | invalid-email | INVALID_EMAIL         | Invalid email format  | EN   |
      | InvalidEmailError        | invalid-email | INVALID_EMAIL         | فرمت ایمیل            | FA   |
      | InvalidNationalCodeError | 1234567890    | INVALID_NATIONAL_CODE | Invalid national code | EN   |
      | InvalidNationalCodeError | 1234567890    | INVALID_NATIONAL_CODE | کد ملی                | FA   |

  @grpc
  Scenario Outline: gRPC handles custom BaseError exceptions
    When a gRPC method raises "<error_type>" error
    Then the gRPC call should fail with status code <grpc_status>
    And the gRPC error message should contain "<expected_message>"
    And the gRPC error code should be "<error_code>"

    Examples:
      | error_type           | grpc_status | error_code       | expected_message               |
      | NotFoundError        | 5           | NOT_FOUND        | Requested resource not found   |
      | InvalidArgumentError | 3           | INVALID_ARGUMENT | Invalid argument provided      |
      | UnauthenticatedError | 16          | UNAUTHENTICATED  | not authorized                 |
      | InternalError        | 13          | INTERNAL_ERROR   | Internal system error occurred |

  @grpc
  Scenario: gRPC reports a ValidationError raised by the handler as INVALID_ARGUMENT
    When a gRPC method receives invalid request
    Then the gRPC call should fail with status code 3
    And the gRPC error code should be "INVALID_ARGUMENT"

  @grpc
  Scenario: A ValidationError raised by the handler is INVALID_ARGUMENT and hides the input
    Given a gRPC server using the exception filter
    When a unary RPC whose handler raises a validation error is invoked
    Then the gRPC unary call should fail with status INVALID_ARGUMENT
    And the gRPC unary failure should not expose "secret-client-value"

  @grpc
  Scenario: A ValidationError inside request_validation is reported as INVALID_ARGUMENT
    Given a gRPC server using the exception filter
    When a unary RPC whose handler validates the request is invoked
    Then the gRPC unary call should fail with status INVALID_ARGUMENT
    And the gRPC unary failure should not expose "secret-client-value"

  @grpc
  Scenario: The internal flag reports every ValidationError as INTERNAL
    Given a gRPC server using the internal-validation exception filter
    When a unary RPC whose handler raises a validation error is invoked
    Then the gRPC unary call should fail with status INTERNAL
    And the gRPC unary failure should not expose "secret-client-value"

  @grpc
  Scenario: gRPC handles unexpected exceptions
    When a gRPC method raises an unexpected exception
    Then the gRPC call should fail with status code 13
    And the gRPC error code should be "INTERNAL_ERROR"

  @grpc
  Scenario: gRPC does not expose internal failure details to the client
    When a gRPC method raises an unexpected exception
    Then the gRPC call should fail with status code 13
    And the gRPC error should not expose the internal failure

  @grpc
  Scenario: gRPC abort serializes additional data that is not plain JSON
    When a gRPC method raises a client error holding a UUID, a date and a big integer
    Then the gRPC call should fail with status code 5
    And the trailing metadata "additional_data" should be valid JSON

  @grpc
  Scenario: gRPC abort replaces oversized additional data with a marker
    When a gRPC method raises a client error holding 100000 characters of additional data
    Then the gRPC call should fail with status code 5
    And the trailing metadata "additional_data" should be the truncation marker

  @grpc
  Scenario Outline: gRPC error trailing metadata
    When a gRPC method raises "<error_type>" error with additional data
    Then the gRPC call should fail
    And the trailing metadata should contain "additional_data" key
    And the trailing metadata "additional_data" should be valid JSON

    Examples:
      | error_type           |
      | NotFoundError        |
      | InvalidArgumentError |

  @grpc
  Scenario Outline: gRPC error message verification
    When a gRPC method raises "<error_type>" error
    Then the error message should match the error's get_message() result

    Examples:
      | error_type           |
      | NotFoundError        |
      | InvalidArgumentError |
      | UnauthenticatedError |

  @grpc @validation
  Scenario Outline: gRPC handles validation errors for phone number, email, and national code
    When a gRPC method raises "<error_type>" validation error with value "<invalid_value>" in language "<lang>"
    Then the gRPC call should fail with status code 3
    And the gRPC error code should be "<error_code>"
    And the gRPC error message should contain "<expected_message_part>"

    Examples:
      | error_type               | invalid_value | error_code            | expected_message_part | lang |
      | InvalidPhoneNumberError  | 08123456789   | INVALID_PHONE         | Invalid Iranian phone | EN   |
      | InvalidPhoneNumberError  | 08123456789   | INVALID_PHONE         | شماره تلفن همراه      | FA   |
      | InvalidEmailError        | invalid-email | INVALID_EMAIL         | Invalid email format  | EN   |
      | InvalidEmailError        | invalid-email | INVALID_EMAIL         | فرمت ایمیل            | FA   |
      | InvalidNationalCodeError | 1234567890    | INVALID_NATIONAL_CODE | Invalid national code | EN   |
      | InvalidNationalCodeError | 1234567890    | INVALID_NATIONAL_CODE | کد ملی                | FA   |

  @grpc
  Scenario: A gRPC server error keeps its message and additional data to the server
    When a gRPC method raises "DatabaseQueryError" error with additional data
    Then the gRPC call should fail with status code 13
    And the trailing metadata should hold no "additional_data" key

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

  @nestjs
  Scenario: A plain Error is left to Nest by the domain filter
    Given a Nest application whose route throws a plain Error
    When the client requests the route
    Then the HTTP status is 500
    And the HTTP body has no code
