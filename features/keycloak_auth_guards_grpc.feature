Feature: Keycloak Auth Guards for gRPC
  Mirrors ArchiPy keycloak_auth_guards_grpc.feature. grpc_auth becomes the GrpcKeycloakAuth decorator of @archinest/grpc/keycloak, a Nest guard on the OidcPort of @archinest/keycloak; the caller is read with GrpcCurrentUser, and GrpcCurrentOwner and GrpcCurrentActor replace get_authenticated_owner and get_authenticated_actor. ArchiPy's sync and async rows become one, the via column is ArchiPy's, and each scenario runs against KeycloakMock and, tagged, against the Keycloak container. ArchiNest-only scenarios follow the mirrored ones.
  Differences: roles are read from the verified access token rather than from UserInfo; UserInfo is still read, so a revoked session is rejected.
  Not applicable from ArchiPy: the auth context manager and plain-context scenarios (a Nest handler always runs on a gRPC call and receives its caller as a parameter) and the FastAPI scenarios (HTTP).

  @ownership-integration
  Scenario Outline: gRPC resolves resource ownership from real Keycloak authentication
    Given a configured <adapter> Keycloak adapter
    And I enable organization of the realm
    And I create a user with username "<user>" and password "pass123"
    And user "<user>" belongs to <count> organizations with organization IDs enabled in UserInfo
    And the default organization requirement is false
    When user "<user>" obtains a token with organization scope "<scope>"
    And the grpc endpoint resolves ownership using "<resolver>" for user "<user>"
    Then the authenticated ownership outcome is "<outcome>" for user "<user>"

    Examples: KeycloakMock
      | adapter | user          | count | scope            | resolver | outcome      |
      | mock    | grpcown0-mock | 0     | personal         | explicit | USER         |
      | mock    | grpcown1-mock | 2     | personal         | request  | USER         |
      | mock    | grpcown2-mock | 1     | selected         | explicit | ORGANIZATION |
      | mock    | grpcown3-mock | 2     | selected         | request  | ORGANIZATION |
      | mock    | grpcown4-mock | 1     | all              | request  | denied       |
      | mock    | grpcown5-mock | 2     | all              | explicit | denied       |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   | user          | count | scope            | resolver | outcome      |
      | container | grpcown0-cont | 0     | personal         | explicit | USER         |
      | container | grpcown1-cont | 2     | personal         | request  | USER         |
      | container | grpcown2-cont | 1     | selected         | explicit | ORGANIZATION |
      | container | grpcown3-cont | 2     | selected         | request  | ORGANIZATION |
      | container | grpcown4-cont | 1     | all              | request  | denied       |
      | container | grpcown5-cont | 2     | all              | explicit | denied       |
      | container | grpcown6-cont | 1     | aliases-selected | explicit | denied       |
      | container | grpcown7-cont | 1     | aliases-selected | request  | denied       |

  @malformed-user-uuid
  Scenario Outline: gRPC rejects a malformed UserInfo subject as unauthenticated
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And Keycloak UserInfo reports subject "not-a-uuid"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  @auth-guards
  Scenario Outline: Auth gRPC handler allows the owner of a resource
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    And the keycloak auth grpc request attribute "user_id" is the id of the current user
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth grpc handler ran as user "grpcuser" with roles including "grpc-reader"

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the servicer context when the token is missing
    Given a configured <adapter> Keycloak adapter via <via>
    When the keycloak auth grpc handler is invoked without metadata
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the servicer context when the token is invalid
    Given a configured <adapter> Keycloak adapter via <via>
    When the keycloak auth grpc handler is invoked with bearer token "not-a-real-jwt"
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts the servicer context when the role is insufficient
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-admin"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "PERMISSION_DENIED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler aborts when the request lacks the resource attribute
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "INVALID_ARGUMENT"

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  Scenario Outline: Auth gRPC handler aborts with an internal status on unexpected failures
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak auth grpc handler crashes with a runtime failure
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "INTERNAL"

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC response-stream handler keeps the auth context while streaming
    Given a configured <adapter> Keycloak adapter via <via>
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
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC response-stream handler rejects a missing token
    Given a configured <adapter> Keycloak adapter via <via>
    And the keycloak auth grpc handler is a response stream
    When the keycloak auth grpc handler is invoked without metadata
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler abort is not rewritten as an internal error
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-reader"
    And the keycloak auth grpc handler aborts the call itself
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "RESOURCE_EXHAUSTED"

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  Scenario Outline: Auth gRPC handler hides the cause of unexpected failures
    Given a configured <adapter> Keycloak adapter via <via>
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires any of roles "grpc-reader"
    And the keycloak auth grpc handler crashes with a runtime failure
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "INTERNAL"
    And the keycloak auth error should not expose "boom"

    Examples: KeycloakMock
      | adapter | via    |
      | mock    | direct |

    @needs-keycloak @needs-envoy
    Examples: Keycloak container
      | adapter   | via    |
      | container | direct |
      | container | envoy  |

  Scenario Outline: Auth gRPC handler denies another user's resource
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth reads the resource from request attribute "user_id"
    And the keycloak auth grpc request attribute "user_id" is "11111111-1111-4111-8111-111111111111"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "PERMISSION_DENIED"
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

  Scenario Outline: Auth gRPC handler requires every role when all roles are required
    Given a configured <adapter> Keycloak adapter
    And I create a user with username "grpcuser" and password "Pass-123a"
    And I create the realm role "grpc-reader" with description "Reader"
    And I assign the realm role "grpc-reader" to the user
    And I have a valid token for "grpcuser" with password "Pass-123a"
    And the keycloak grpc auth requires all of roles "grpc-reader,grpc-admin"
    When the keycloak auth grpc handler is invoked with the current access token
    Then the keycloak auth servicer context was aborted with status "PERMISSION_DENIED"

    Examples: KeycloakMock
      | adapter |
      | mock    |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   |
      | container |

  Scenario Outline: Auth gRPC handler allows a granted UMA permission
    Given a configured <adapter> Keycloak adapter
    And a configured <adapter> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "grpc-doc" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak grpc auth requires permissions "grpc-doc#read"
    When the keycloak auth grpc handler is invoked with the bearer access token of user "<user>"
    Then the keycloak auth call was answered without an error

    Examples: KeycloakMock
      | adapter | client         | user                | role                |
      | mock    | grpcperm1-mock | grpcperm1-user-mock | grpcperm1-role-mock |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   | client         | user                | role                |
      | container | grpcperm1-cont | grpcperm1-user-cont | grpcperm1-role-cont |

  Scenario Outline: Auth gRPC handler denies an ungranted UMA permission
    Given a configured <adapter> Keycloak adapter
    And a configured <adapter> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "grpc-doc" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak grpc auth requires permissions "grpc-doc#write"
    When the keycloak auth grpc handler is invoked with the bearer access token of user "<user>"
    Then the keycloak auth servicer context was aborted with status "PERMISSION_DENIED"
    And the keycloak auth grpc handler did not run

    Examples: KeycloakMock
      | adapter | client         | user                | role                |
      | mock    | grpcperm2-mock | grpcperm2-user-mock | grpcperm2-role-mock |

    @needs-keycloak
    Examples: Keycloak container
      | adapter   | client         | user                | role                |
      | container | grpcperm2-cont | grpcperm2-user-cont | grpcperm2-role-cont |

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
      | container | 60  | 1     |
