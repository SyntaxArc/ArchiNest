Feature: App Utilities
  Mirrors ArchiPy app_utils.feature over a real NestJS Express application built by AppUtils.createHttpApp; "FastAPI" becomes "NestJS". The server-sent events scenarios use the Nest @Sse() decorator, because ArchiPy has no helper of its own for them.
  Differences: a Nest application has no title of its own, so the title is checked in the OpenAPI document; Nest answers a method or route it does not serve with 404 where FastAPI answers 405; the CONNECT row is left out because Node closes such a connection; CORS credentials are off by default and cannot be combined with the "*" origin, where ArchiPy allows them by default and then answers any origin with credentials; an error after a stream has started reaches the client as an error event with the body of the exception filter.
  The gRPC scenarios run a real in-process server built by createGrpcApp with @archinest/grpc, and ArchiPy's sync and async rows become one. grpc-js cannot compress server responses, so there is no SERVER_COMPRESSION setting; the compression rows set STUB_COMPRESSION.
  Not applicable from ArchiPy: the tuple and set rows of the interceptor order (TypeScript passes an array), the WebSocket handshake scenarios, and the Uvicorn argument scenarios, of which only the TLS key without a certificate applies to the HTTP section.

  Scenario: Create a NestJS app with default settings
    When a NestJS app is created
    Then exception handlers should be registered

  Scenario: A NestJS app serves its OpenAPI document and Swagger UI when their URLs are set
    Given a NestJS app with the project name "Greeter", the docs URL "/docs" and the OpenAPI URL "/openapi.json"
    When I request the path "/openapi.json"
    Then the response should return status code 200
    And the OpenAPI document should have the title "Greeter"
    And the OpenAPI document should describe the common error responses of "GET /test"
    When I request the path "/docs"
    Then the response media type should be "text/html"

  Scenario Outline: A NestJS app without a docs URL answers <path> with 404
    When a NestJS app is created
    And I request the path "<path>"
    Then the response should return status code 404

    Examples:
      | path          |
      | /docs         |
      | /openapi.json |

  Scenario: HTTP settings configure the server
    Given a NestJS app built from the settings "HTTP__API_PREFIX=api; HTTP__TIMEOUT_KEEP_ALIVE=30; HTTP__DATE_HEADER=false; HTTP__SERVER_HEADER=false"
    When I request the path "/api/test"
    Then the response should return status code 200
    And the response should not have the header "date"
    And the response should not have the header "x-powered-by"
    And the server should keep idle connections for 30 seconds

  Scenario: NestJS rejects a request body above the configured limit
    Given a NestJS form endpoint with request body limit 32 and form field limit 1
    When I submit the URL-encoded form "name=abcdefghijklmnopqrstuvwxyz0123456789"
    Then the response should return status code 413
    And the response media type should be "text/plain"

  Scenario Outline: NestJS applies the configured form field count limit
    Given a NestJS form endpoint with request body limit 32 and form field limit 1
    When I submit the URL-encoded form "<body>"
    Then the response should return status code <status>
    And the response media type should be "application/json"

    Examples:
      | body                 | status |
      | name=ArchiPy         | 200    |
      | name=ArchiPy&extra=1 | 400    |

  Scenario: Handle a common custom exception
    Given a NestJS app
    When an endpoint raises a "BaseError"
    Then the response should have status code 500

  Scenario: Handle validation errors in NestJS
    Given a NestJS app
    When an endpoint raises a validation error
    Then the response should have status code 422

  Scenario: Generate unique route ID
    Given a NestJS route with tag "user" and name "get_user_info"
    When a unique ID is generated
    Then the unique ID should be "user-get_user_info"

  Scenario: Setup CORS middleware
    Given a NestJS app with CORS configuration
    Then the app should allow origins "https://example.com"
    And the app should have expose headers "X-Total-Count, X-Request-ID"
    And the app should have max age 600

  Scenario Outline: CORS should reject requests from disallowed origins
    Given a NestJS app with CORS configuration
    When I make a request with origin "<origin>"
    Then the response should NOT have access-control-allow-origin header

    Examples:
      | origin                        |
      | https://malicious.com         |
      | https://subdomain.example.com |
      | https://example.com:8080      |
      | http://example.com            |
      | null                          |
      | https://attacker.org          |

  Scenario Outline: CORS should reject requests with disallowed HTTP methods
    Given a NestJS app with CORS configuration
    When I make a <method> request with origin "https://example.com"
    Then the response should return status code 404

    Examples:
      | method  |
      | PUT     |
      | DELETE  |
      | PATCH   |
      | TRACE   |

  Scenario Outline: CORS should reject requests with disallowed headers
    Given a NestJS app with CORS configuration
    When I send a request to test endpoint with origin "https://example.com" and custom header "<header>"
    Then the custom header should NOT be in access-control-expose-headers

    Examples:
      | header           |
      | X-Custom-Token   |
      | X-Api-Key        |
      | X-Debug          |
      | Cookie           |
      | X-Requested-With |

  Scenario Outline: CORS preflight should reject disallowed methods
    Given a NestJS app with CORS configuration
    When I make an OPTIONS preflight requesting method "<method>"
    Then the response should NOT have access-control-allow-methods header

    Examples:
      | method |
      | PUT    |
      | DELETE |
      | PATCH  |
      | TRACE  |

  Scenario Outline: CORS preflight should reject disallowed headers
    Given a NestJS app with CORS configuration
    When I make an OPTIONS preflight requesting header "<header>"
    Then the response should NOT have access-control-allow-headers header

    Examples:
      | header         |
      | X-Custom-Token |
      | X-Api-Key      |
      | X-Debug        |
      | Cookie         |

  Scenario Outline: CORS should reject wrong Content-Type
    Given a NestJS app with CORS configuration
    When I send a POST request to test endpoint with origin "https://example.com" and custom content-type "<content_type>"
    Then the response should return status code 404

    Examples:
      | content_type    |
      | application/xml |
      | text/plain      |
      | multipart/form  |

  Scenario Outline: CORS preflight should reject incomplete requests
    Given a NestJS app with CORS configuration
    When I make an OPTIONS preflight <preflight_type>
    Then the response should NOT have access-control-allow-methods header

    Examples:
      | preflight_type                               |
      | without Origin header                        |
      | without Access-Control-Request-Method header |
      | with invalid Origin                          |

  Scenario: Default app should not register optional middleware
    When a NestJS app is created
    Then the app should not have GZip middleware
    And the app should not have TrustedHost middleware
    And the app should not have HTTPS redirect middleware

  Scenario: GZip middleware compresses large responses
    Given a NestJS app with GZip middleware enabled
    When I request the large payload endpoint with gzip accepted
    Then the response should have content-encoding gzip

  Scenario: GZip middleware skips small responses
    Given a NestJS app with GZip middleware enabled
    When I request the small payload endpoint with gzip accepted
    Then the response should not have content-encoding gzip

  Scenario: TrustedHost middleware allows configured host
    Given a NestJS app with TrustedHost middleware enabled for "testserver"
    When I request the test endpoint
    Then the response should return status code 200

  Scenario Outline: TrustedHost middleware rejects invalid host
    Given a NestJS app with TrustedHost middleware enabled for "testserver"
    When I request the test endpoint with host "<host>"
    Then the response should return status code 400

    Examples:
      | host         |
      | evil.com     |
      | attacker.org |

  Scenario: TrustedHost middleware skips when allowed hosts is empty
    Given a NestJS app with TrustedHost enabled and no allowed hosts
    Then the app should not have TrustedHost middleware

  Scenario: HTTPS redirect middleware redirects HTTP requests
    Given a NestJS app with HTTPS redirect middleware enabled
    When I request the test endpoint without following redirects
    Then the response should return status code 307
    And the response location should use https scheme

  Scenario: HTTPS redirect middleware is not registered when disabled
    Given a NestJS app with HTTPS redirect middleware disabled
    When I request the test endpoint
    Then the response should return status code 200
    And the app should not have HTTPS redirect middleware

  Scenario: Server-sent events are delivered as an event stream
    Given a NestJS app with a server-sent events endpoint
    When the client reads 3 server-sent events
    Then the response should be an event stream
    And the client should have received the events "event-0,event-1,event-2"

  Scenario: Server-sent events are flushed incrementally
    Given a NestJS app with a server-sent events endpoint
    When the client reads 3 server-sent events
    Then the first event should have arrived before the stream finished

  Scenario: GZip middleware does not compress or buffer server-sent events
    Given a NestJS app with GZip middleware enabled and a server-sent events endpoint
    When the client reads 3 server-sent events
    Then the client should have received the events "event-0,event-1,event-2"
    And the response should not be compressed
    And the first event should have arrived before the stream finished

  Scenario: A failure mid-stream keeps events already delivered
    Given a NestJS app with a server-sent events endpoint
    When the client reads a server-sent events stream that fails after the first event
    Then the client should have received the events "event-0"

  Scenario Outline: A failure mid-stream reaches the client as a safe error event
    Given a NestJS app with a server-sent events endpoint
    When the client reads a server-sent events stream that fails after the first event with <failure>
    Then the client should have received an error event with code "<code>"
    And the event stream should not contain "<secret>"
    And the error "<secret>" should have been captured

    Examples: Failures
      | failure          | code          | secret        |
      | a plain error    | UNKNOWN_ERROR | stream failed |
      | a database error | DATABASE_ERROR | select secret |

  Scenario: Server-sent events stop when the client disconnects
    Given a NestJS app with a server-sent events endpoint
    When the client reads 2 of an endless server-sent events stream and disconnects
    Then the server should stop producing events

  Scenario: Concurrent clients each receive the full event stream
    Given a NestJS app with a server-sent events endpoint
    When 5 clients read 3 server-sent events concurrently
    Then every client should have received the events "event-0,event-1,event-2"

  Scenario: Server-sent events carry CORS headers for allowed origins
    Given a NestJS app with a server-sent events endpoint
    When the client reads 2 server-sent events from origin "https://example.com"
    Then the client should have received the events "event-0,event-1"
    And the response should allow origin "https://example.com"

  Scenario: Server-sent events omit CORS headers for disallowed origins
    Given a NestJS app with a server-sent events endpoint
    When the client reads 2 server-sent events from origin "https://evil.example"
    Then the response should not allow any origin

  Scenario: TrustedHost middleware allows server-sent events for a configured host
    Given a NestJS app with TrustedHost middleware enabled for "127.0.0.1" and a server-sent events endpoint
    When the client reads 2 server-sent events with host "127.0.0.1"
    Then the client should have received the events "event-0,event-1"

  Scenario: TrustedHost middleware rejects server-sent events for an invalid host
    Given a NestJS app with TrustedHost middleware enabled for "127.0.0.1" and a server-sent events endpoint
    When the client reads 2 server-sent events with host "evil.com"
    Then the event stream request should return status code 400
    And the client should have received no events

  Scenario: An error raised before the stream starts is mapped to an HTTP status
    Given a NestJS app with a server-sent events endpoint
    When the client reads a server-sent events stream that is rejected before it starts
    Then the event stream request should return status code 400
    And the client should have received no events

  Scenario: A TLS key without a certificate is rejected
    Then building a configuration from the following fails with "ssl_keyfile_and_certfile_required_together":
      """
      {
        "HTTP": {
          "TLS": {
            "KEYFILE": "/tls/key.pem"
          }
        }
      }
      """

  Scenario: A wildcard origin with credentials is rejected
    Then building a configuration from the following fails with "cors_wildcard_origin_with_credentials":
      """
      {
        "HTTP": {
          "CORS": {
            "ALLOW_CREDENTIALS": true
          }
        }
      }
      """

  Scenario: The default CORS settings answer any origin without credentials
    Given a NestJS app with default CORS settings
    When I make a request with origin "https://anywhere.example"
    Then the response should allow any origin without credentials

  Scenario: A gRPC app runs custom interceptors in the order they were given
    Given custom gRPC interceptors "first,second,third"
    When a gRPC app is created with the custom interceptors
    Then the gRPC app should run the custom interceptors in the order "first,second,third"

  Scenario Outline: A gRPC server with TLS serves a TLS channel
    When a gRPC server with TLS is called by a TLS channel with mutual TLS <mtls> and a client certificate <client>
    Then the TLS call should be <outcome>

    Examples:
      | mtls         | client        | outcome  |
      | not required | not presented | served   |
      | required     | presented     | served   |
      | required     | not presented | rejected |

  Scenario: A gRPC server without TLS keeps serving plaintext channels
    When a gRPC server without TLS is called by a plaintext channel
    Then the TLS call should be served

  Scenario Outline: A gRPC server and channel apply the configured compression and string options
    When a gRPC server with <compression> compression and a string option is called by a channel with the same settings
    Then the TLS call should be served
    And a call to the stopped gRPC server should be rejected

    Examples:
      | compression |
      | gzip        |
      | deflate     |
      | none        |

  Scenario Outline: The gRPC config checks its compression and shutdown grace
    When the gRPC config field <field> is set to <value>
    Then the gRPC field setting should be <outcome>

    Examples:
      | field                  | value  | outcome  |
      | STUB_COMPRESSION       | gzip   | accepted |
      | STUB_COMPRESSION       | brotli | rejected |
      | SHUTDOWN_GRACE_SECONDS | 2      | accepted |
      | SHUTDOWN_GRACE_SECONDS | -1     | rejected |

  Scenario Outline: The gRPC config checks its TLS settings
    When a gRPC config is built with <settings>
    Then the gRPC config should be <outcome>

    Examples:
      | settings                                  | outcome  |
      | TLS.IS_ENABLED                            | rejected |
      | TLS.IS_ENABLED,TLS.CERT_FILE              | rejected |
      | TLS.IS_ENABLED,TLS.CERT_FILE,TLS.KEY_FILE | accepted |
      | TLS.REQUIRE_CLIENT_AUTH                   | rejected |
      | TLS.REQUIRE_CLIENT_AUTH,TLS.CA_FILE       | accepted |
      | STUB_TLS.CERT_FILE                        | rejected |
      | STUB_TLS.CERT_FILE,STUB_TLS.KEY_FILE      | accepted |

  Scenario Outline: A rate limiter without a store stops a fail-closed gRPC server
    Given gRPC rate limiting is enabled with fail closed set to <fail_closed> and no counter store
    When the gRPC app is set up
    Then the gRPC rate limit setup should <outcome>

    Examples:
      | fail_closed | outcome                          |
      | true        | raise the initialization error   |
      | false       | continue without the interceptor |
