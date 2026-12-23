Feature: Keycloak Auth Guards for gRPC
  Mirrors the gRPC handler scenarios of ArchiPy keycloak_auth_guards_grpc.feature. grpc_auth becomes the GrpcKeycloakAuth decorator of @archinest/grpc/keycloak, a Nest guard on the OidcPort of @archinest/keycloak, and the caller is read with GrpcCurrentUser. ArchiPy's sync and async rows become one, and each scenario runs against KeycloakMock and, tagged, against the Keycloak container.
  Differences: roles are read from the verified access token rather than from UserInfo; UserInfo is still read, so a revoked session is rejected.
  Not applicable from ArchiPy: organization ownership and the actor and owner helpers (@archinest/keycloak has no organization ownership), UMA permissions (the OidcPort has no permission check here), the auth context manager and plain-context scenarios (a Nest handler always runs on a gRPC call and receives its caller as a parameter), the Envoy rows and the FastAPI scenarios (HTTP).

  @auth-guards
  Scenario Outline: Auth gRPC handler allows the owner of a resource
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    And the keycloak auth grpc request attribute "user_id" is the id of the current user
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth grpc handler ran as user "grpcuser" with roles including "grpc-reader"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: Auth gRPC handler denies another user's resource
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    And the keycloak auth grpc request attribute "user_id" is "11111111-1111-4111-8111-111111111111"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "PERMISSION_DENIED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: An admin role bypasses resource ownership
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    And the keycloak grpc auth treats "grpc-reader" as an admin role
    And the keycloak auth grpc request attribute "user_id" is "11111111-1111-4111-8111-111111111111"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth grpc handler ran as user "grpcuser" with roles including "grpc-reader"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the call when the token is missing
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    When the keycloak auth grpc handler is invoked without metadata
    Then the keycloak auth call was answered with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the call when the token is invalid
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    When the keycloak auth grpc handler is invoked with bearer token "not-a-real-jwt"
    Then the keycloak auth call was answered with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the call when the role is insufficient
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-admin"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "PERMISSION_DENIED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: Auth gRPC handler requires every role when all roles are required
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires all of roles "grpc-reader,grpc-admin"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "PERMISSION_DENIED"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts when the request lacks the resource attribute
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "INVALID_ARGUMENT"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @malformed-user-uuid
  Scenario Outline: gRPC rejects a malformed UserInfo subject as unauthenticated
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And Keycloak UserInfo reports subject "not-a-uuid"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC response-stream handler sees the caller while streaming
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-reader"
    And the keycloak auth grpc handler is a response stream
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth grpc handler ran as user "grpcuser" with roles including "grpc-reader"
    And the keycloak auth grpc handler returned "a,b"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC response-stream handler rejects a missing token
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak auth grpc handler is a response stream
    When the keycloak auth grpc handler is invoked without metadata
    Then the keycloak auth call was answered with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler abort is not rewritten as an internal error
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-reader"
    And the keycloak auth grpc handler aborts the call itself
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "RESOURCE_EXHAUSTED"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: Auth gRPC handler hides the cause of unexpected failures
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak auth grpc handler crashes with a runtime failure
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth call was answered with status "INTERNAL"
    And the keycloak auth error should not expose "boom"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: UserInfo lookups are cached only when a TTL is configured
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak auth remote cache TTL is <ttl> seconds
    When the keycloak auth grpc handler is invoked with the current access token
    And the keycloak auth grpc handler is invoked with the current access token
    Then Keycloak UserInfo was read <reads> times

    Examples: KeycloakMock
      | adapter | ttl | reads |
      | mock    | 0   | 2     |
      | mock    | 60  | 1     |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   | ttl | reads |
      | container | 0   | 2     |
