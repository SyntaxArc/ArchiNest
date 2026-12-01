Feature: Domain exception filter
  As an API consumer
  I want every domain error to reach me as a stable JSON body with the right status
  So that clients can react to the code without parsing messages

  ArchiPy maps errors to HTTP and gRPC responses in its error_handling.feature; ArchiNest maps BaseError subclasses to one JSON body shape through DomainExceptionFilter and toErrorBody.
  The body carries statusCode, code and message, plus details for client errors.
  Server errors (status 500 and above) never expose their message, details or cause.
  Errors that are not BaseError instances are left to Nest's default handling.

  Scenario Outline: The body of a <error> is built from the error
    When the error body of a <error> with message "<message>" and details <details> is built
    Then the body status is <status>
    And the body code is "<code>"
    And the body message is "<expected_message>"
    And the body details are <expected_details>

    Examples: Error bodies
      | error              | message                  | details          | status | code           | expected_message           | expected_details |
      | NotFoundError      | Requested resource not found | none         | 404    | NOT_FOUND      | Requested resource not found | absent         |
      | AlreadyExistsError | Resource already exists  | {"email":"a@b.c"} | 409   | ALREADY_EXISTS | Resource already exists    | {"email":"a@b.c"} |
      | InvalidArgumentError | bad input              | {"field":"x"}    | 400    | INVALID_ARGUMENT | bad input                | {"field":"x"}    |
      | PermissionDeniedError | no access             | none             | 403    | PERMISSION_DENIED | no access               | absent           |
      | InternalError      | connection refused to a db | {"sql":"select 1"} | 500 | INTERNAL_ERROR | Internal server error      | absent           |
      | BadGatewayError    | upstream said no         | {"upstream":"x"} | 502    | BAD_GATEWAY    | Internal server error      | absent           |

  Scenario: A custom error code replaces the default one
    When the error body of a AlreadyExistsError with code "USER_ALREADY_EXISTS" is built
    Then the body code is "USER_ALREADY_EXISTS"
    And the body status is 409

  Scenario: The filter replies with the stable body and the error status
    Given a filter over a fake HTTP adapter
    When the filter catches an AlreadyExistsError with details {"email":"a@b.c"} and code "USER_ALREADY_EXISTS"
    Then the adapter replied once with status 409
    And the reply body is {"statusCode":409,"code":"USER_ALREADY_EXISTS","message":"Resource already exists","details":{"email":"a@b.c"}}

  Scenario: The filter omits details when the error carries none
    Given a filter over a fake HTTP adapter
    When the filter catches a NotFoundError without details
    Then the reply body is {"statusCode":404,"code":"NOT_FOUND","message":"Requested resource not found"}

  Scenario: The filter never leaks a server error
    Given a filter over a fake HTTP adapter
    When the filter catches an InternalError with the message "connection refused to a database" and details {"sql":"select 1"}
    Then the reply body is {"statusCode":500,"code":"INTERNAL_ERROR","message":"Internal server error"}

  Scenario Outline: A Nest application answers <error> with status <status>
    Given a Nest application whose route throws a <error> with details <details>
    When the client requests the route
    Then the HTTP status is <status>
    And the HTTP body has code "<code>"
    And the HTTP body details are <expected_details>

    Examples: HTTP answers
      | error                | details           | status | code              | expected_details  |
      | NotFoundError        | none              | 404    | NOT_FOUND         | absent            |
      | AlreadyExistsError   | {"email":"a@b.c"} | 409    | ALREADY_EXISTS    | {"email":"a@b.c"} |
      | InvalidArgumentError | {"field":"x"}     | 400    | INVALID_ARGUMENT  | {"field":"x"}     |
      | InternalError        | {"sql":"select 1"} | 500   | INTERNAL_ERROR    | absent            |

  Scenario: A plain Error is left to Nest's default handling
    Given a Nest application whose route throws a plain Error
    When the client requests the route
    Then the HTTP status is 500
    And the HTTP body has no code
