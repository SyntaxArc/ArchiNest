@unit
Feature: gRPC helpers
  Mirrors ArchiPy grpc_helpers.feature. ArchiPy's sync and async client interceptor bases become one GrpcClientInterceptor whose intercept method receives the call details before the call starts, so the same scenarios run against a real in-process server for all four call kinds.
  Not applicable from ArchiPy: replacing the global configuration and the cached auth configuration (ArchiNest has no global config; the auth section is passed in), and "Base client interceptors cannot be instantiated directly" (TypeScript rejects that at compile time).
  The protobuf DTO, TLS, compression and server interceptor scenarios after the mirrored ones are ArchiNest's own.

  Scenario: Tuple metadata is normalized to a string dict
    Given identifier metadata with tuple entries:
      | key        | value |
      | x-trace-id | abc   |
      | x-tenant   | acme  |
    When identifier metadata is normalized
    Then the normalized identifier metadata has 2 entries
    And the normalized identifier metadata maps "x-trace-id" to "abc"
    And the normalized identifier metadata maps "x-tenant" to "acme"

  Scenario: Longer tuples use the first two items and list pairs are ignored
    Given identifier metadata with list-style pair "x-a" and "1"
    And identifier metadata with a three-item tuple "x-b", "2" and "extra"
    When identifier metadata is normalized
    Then the normalized identifier metadata has 1 entries
    And the normalized identifier metadata maps "x-b" to "2"

  Scenario: Attribute-style metadata entries are normalized
    Given identifier metadata with attribute entries:
      | key      | value |
      | x-source | grpc  |
    When identifier metadata is normalized
    Then the normalized identifier metadata maps "x-source" to "grpc"

  Scenario: Bytes values are decoded and invalid bytes are dropped
    Given identifier metadata with bytes value "caf" followed by invalid byte under key "x-bin"
    When identifier metadata is normalized
    Then the normalized identifier metadata maps "x-bin" to "caf"

  Scenario: Non-string values are converted to strings
    Given identifier metadata with integer value 42 under key "x-count"
    When identifier metadata is normalized
    Then the normalized identifier metadata maps "x-count" to "42"

  Scenario: Malformed entries are skipped
    Given identifier metadata with tuple entries:
      | key  | value |
      | x-ok | yes   |
    And identifier metadata with a one-item tuple "lonely"
    And identifier metadata with a bare string entry "not-a-pair"
    When identifier metadata is normalized
    Then the normalized identifier metadata has 1 entries
    And the normalized identifier metadata maps "x-ok" to "yes"

  Scenario: Empty metadata yields an empty dict
    Given identifier metadata that is empty
    When identifier metadata is normalized
    Then the normalized identifier metadata has 0 entries

  Scenario: Later duplicate keys win
    Given identifier metadata with tuple entries:
      | key | value |
      | x-k | first |
      | x-k | last  |
    When identifier metadata is normalized
    Then the normalized identifier metadata maps "x-k" to "last"

  Scenario Outline: Bearer token is extracted from the authorization header
    Given identifier metadata with header "<header>" and value "<value>"
    When the bearer token is extracted from identifier metadata
    Then the extracted identifier bearer token is "<token>"

    Examples:
      | header        | value            | token   |
      | authorization | Bearer abc.def   | abc.def |
      | Authorization | Bearer abc.def   | abc.def |
      | authorization | bearer abc.def   | abc.def |
      | authorization | BEARER abc.def   | abc.def |
      | authorization | Bearer   abc.def | abc.def |

  Scenario Outline: Bearer extraction yields nothing for unusable headers
    Given identifier metadata with header "<header>" and value "<value>"
    When the bearer token is extracted from identifier metadata
    Then no identifier bearer token is extracted

    Examples:
      | header        | value      |
      | authorization | Basic abc  |
      | authorization | Bearer     |
      | authorization | abcdef     |
      | x-other       | Bearer abc |

  Scenario: Bearer extraction yields nothing without metadata
    Given identifier metadata that is empty
    When the bearer token is extracted from identifier metadata
    Then no identifier bearer token is extracted

  Scenario: Bearer token is extracted from bytes metadata values
    Given identifier metadata with bytes header "authorization" and value "Bearer xyz"
    When the bearer token is extracted from identifier metadata
    Then the extracted identifier bearer token is "xyz"

  Scenario: Subject is resolved from a valid access token
    Given identifier metadata with a valid access token for a new user
    When the subject is resolved from identifier metadata
    Then the resolved identifier subject is the user UUID

  Scenario: Subject is not resolved from a refresh token
    Given identifier metadata with a refresh token for a new user
    When the subject is resolved from identifier metadata
    Then no identifier subject is resolved

  Scenario: Subject is not resolved from an expired access token
    Given identifier metadata with an expired access token for a new user
    When the subject is resolved from identifier metadata
    Then no identifier subject is resolved

  Scenario: Subject is not resolved from a token signed with another key
    Given identifier metadata with an access token signed with another key
    When the subject is resolved from identifier metadata
    Then no identifier subject is resolved

  Scenario: Subject is not resolved from a malformed token
    Given identifier metadata with header "authorization" and value "Bearer not-a-jwt"
    When the subject is resolved from identifier metadata
    Then no identifier subject is resolved

  Scenario: Subject is not resolved without an authorization header
    Given identifier metadata that is empty
    When the subject is resolved from identifier metadata
    Then no identifier subject is resolved

  Scenario: Explicit auth configuration overrides the global one
    Given identifier metadata with an access token signed with another key
    When the subject is resolved from identifier metadata using that other key configuration
    Then the resolved identifier subject is the user UUID

  Scenario: Client call details expose their fields
    Given a running gRPC test server
    And a recording client interceptor
    When a "unary_unary" call with request "req-0" and metadata "x-a=1" is intercepted
    Then the recorded call details report the unary method, a timeout within 5 seconds and metadata "x-a=1"

  Scenario Outline: Interceptor passes call details and request through unchanged
    Given a running gRPC test server
    And a recording client interceptor
    When a "<kind>" call with request "req-1" and metadata "x-orig=keep" is intercepted
    Then the server received request "req-1" with client metadata "x-orig" set to "keep"
    And the server received no client metadata "x-token"
    And the intercepted call returned "req-1"

    Examples:
      | kind          |
      | unary_unary   |
      | unary_stream  |
      | stream_unary  |
      | stream_stream |

  Scenario Outline: Interceptor adds metadata before calling the continuation
    Given a running gRPC test server
    And a client interceptor adding "x-token" with "secret"
    When a "<kind>" call with request "req-2" and metadata "x-orig=keep" is intercepted
    Then the server received request "req-2" with client metadata "x-token" set to "secret"
    And the server received request "req-2" with client metadata "x-orig" set to "keep"

    Examples:
      | kind          |
      | unary_unary   |
      | unary_stream  |
      | stream_unary  |
      | stream_stream |

  Scenario: Streaming response is consumable through the interceptor
    Given a running gRPC test server
    And a recording client interceptor
    When a "stream_stream" call with request "a,b,c" and metadata "x-orig=keep" is intercepted
    Then the intercepted call returned "a,b,c"

  Scenario: Interceptor propagates continuation errors
    Given a gRPC test server whose unary method fails with "NotFoundError"
    And a recording client interceptor
    When a "unary_unary" call with request "boom" and metadata "x-orig=keep" is intercepted
    Then the intercepted call failed with status NOT_FOUND

  Scenario Outline: Method names are parsed into package, service and method
    When the gRPC method name "<full_name>" is parsed
    Then the parsed gRPC method has package "<package>", service "<service>" and method "<method>"

    Examples:
      | full_name         | package | service | method |
      | /pkg.sub.Svc/Call | pkg.sub | Svc     | Call   |
      | /Svc/Call         | (none)  | Svc     | Call   |
      | /pkg.Svc          | pkg     | Svc     | (none) |

  Scenario: A protobuf DTO is filled from a message and turned back into one
    Given a protobuf DTO mapped to the test message type
    When the DTO is built from a message with data "hello"
    Then the DTO holds data "hello"
    And the DTO turns back into a message of the mapped type with data "hello"

  Scenario: A protobuf DTO rejects a message of another type
    Given a protobuf DTO mapped to the test message type
    When the DTO is built from a message of another type
    Then the protobuf DTO failed with error code "INVALID_ENTITY"

  Scenario: A protobuf DTO without a mapped message type is rejected
    Given a protobuf DTO without a mapped message type
    When the DTO is built from a message with data "hello"
    Then the protobuf DTO failed with error code "PROTO_CLASS_NOT_MAPPED"

  Scenario: A server interceptor sees the parsed method name
    Given a running gRPC test server with a method-recording server interceptor
    When a "unary_unary" call is made to the test server
    Then the server interceptor saw package "archinest.test.v1", service "TestService" and method "Unary"

  Scenario: The call metrics record the status and leave no active request
    Given a running gRPC test server with call metrics
    When a "unary_unary" call is made to the test server
    Then the gRPC duration metric has one "OK" call to "archinest.test.v1.TestService/Unary"
    And the gRPC active request count is 0

  Scenario: A client interceptor replaces the request before it is sent
    Given a running gRPC test server
    And a client interceptor rewriting each request to "rewritten"
    When a "unary_unary" call with request "original" and metadata "x-tenant=acme" is intercepted
    Then the server received request "rewritten" with client metadata "x-tenant" set to "acme"

  Scenario: Errors are sent in the configured language
    Given a gRPC test server with language "FA" whose unary method fails with "NotFoundError"
    When the unary method is called without options
    Then the call fails with the "FA" message of NotFoundError

  Scenario: Calls above the concurrency limit are refused
    Given a gRPC test server allowing 1 concurrent call
    When two unary calls overlap
    Then one call is served and one is refused as "RESOURCE_EXHAUSTED"

  Scenario: A protobuf DTO reads a timestamp as text
    Given a protobuf DTO with a timestamp field
    When the DTO is built from a message stamped 1700000000 seconds after the epoch
    Then the DTO timestamp is "2023-11-14T22:13:20Z"
    And the DTO turns back into a message stamped 1700000000 seconds after the epoch
