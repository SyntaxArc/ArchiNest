@needs-keycloak
Feature: Keycloak Auth Guards Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_auth_guards.feature. ArchiPy has FastAPI dependencies and gRPC interceptors; ArchiNest has the Nest KeycloakAuthGuard, RolesGuard, the Public, Roles, AllRoles, Scopes and CurrentUser decorators and a pluggable token extractor.
  The guards registered for KeycloakMock reject expired, malformed and subject-less tokens and enforce roles, scopes and client roles without Docker, and run after the scenarios mirrored from ArchiPy.
  Real tokens issued by the Keycloak container drive in-process Nest applications served over HTTP, and the DomainExceptionFilter turns the domain errors into the response bodies asserted here.
  Not applicable: gRPC handlers, UMA permissions, resource ownership and organization ownership, because ArchiNest has no such guards.
  Not applicable from ArchiPy keycloak_auth_guards.feature, by reason. UMA permissions (3), resource ownership by path parameter and the admin bypass (6), organization and personal ownership, actor and owner helpers and malformed UUID checks (19): ArchiNest has no UMA, ownership or organization concept. gRPC handler scenarios (2). UserInfo organization scenarios (2) and real Keycloak ownership (1): the Nest guard verifies the access token and reads no UserInfo. The ArchiPy scenario about a malformed UserInfo subject is replaced by the subject-less token scenario in this feature (the guards registered for the mock).
  ArchiPy keycloak_auth_guards_grpc.feature is not ported because there is no gRPC server. The caching scenarios of keycloak_auth_guards_cache_envoy.feature are in the feature of the same name.

  @guards
  Scenario: Auth NestJS guard sets the auth context for a valid token
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/me" with the access token
    Then the response status should be 200
    And the response field "username" should be "alice"
    When I call GET "/demo/actor" with the access token
    Then the response status should be 200
    And the response field "actorId" should equal the subject of the token

  @guards
  Scenario: Auth NestJS guard accepts a client role from resource access
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/client-role" with the access token
    Then the response status should be 200

  @guards
  Scenario: Auth NestJS guard rejects missing credentials
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    When I call GET "/demo/me" without a token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_MISSING_TOKEN"
    When I call GET "/demo/me" with the authorization header "Basic abc"
    Then the response status should be 401

  @guards
  Scenario: Auth NestJS guard rejects a garbage token
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    When I call GET "/demo/me" with the token "garbage"
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Auth NestJS guard rejects an expired token
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I create a user with username "expireduser" and password "Pass-123a"
    And the realm access token lifespan is 1 second
    And I have a valid token for "expireduser" with password "Pass-123a"
    When I wait 3 seconds
    And I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_TOKEN_EXPIRED"

  @guards
  Scenario: Auth NestJS guard rejects a caller without the required role
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/any-role" with the access token
    Then the response status should be 403
    And the response field "code" should be "KEYCLOAK_INSUFFICIENT_PERMISSIONS"
    And the missing any of roles should be "admin,auditor"

  @guards
  Scenario: Auth NestJS guard allows a caller holding one of the roles
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I create a user with username "adminuser" and password "Pass-123a"
    And I assign the realm role "admin" to the user
    And I have a valid token for "adminuser" with password "Pass-123a"
    When I call GET "/demo/any-role" with the access token
    Then the response status should be 200
    When I call GET "/admin-only" with the access token
    Then the response status should be 200
    When I call GET "/manual" with the access token
    Then the response status should be 200

  @guards
  Scenario: Auth NestJS guard requires every role when all roles are required
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/all-roles" with the access token
    Then the response status should be 403
    And the missing all of roles should be "admin"

  @guards
  Scenario: Auth NestJS guard enforces scopes
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/scoped" with the access token
    Then the response status should be 200
    When I call GET "/demo/missing-scope" with the access token
    Then the response status should be 403
    And the missing scopes should be "reports:write"

  @guards
  Scenario: Auth NestJS guard skips public handlers and applies class level roles
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/open" without a token
    Then the response status should be 200
    When I call GET "/admin-only/health" without a token
    Then the response status should be 200
    When I call GET "/admin-only" with the access token
    Then the response status should be 403
    When I call GET "/demo/public-user" without a token
    Then the response status should be 401

  @guards
  Scenario: Auth NestJS guards registered through the module only apply where used
    Given a configured container Keycloak adapter
    And a Nest application whose guards are not registered globally
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/any-role" without a token
    Then the response status should be 200
    When I call GET "/manual" without a token
    Then the response status should be 401
    When I call GET "/manual" with the access token
    Then the response status should be 403

  @guards
  Scenario: Auth NestJS guard reads the token through a custom extractor
    Given a configured container Keycloak adapter
    And a Nest application using a custom token extractor
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/me" with the access token in the header "x-access-token"
    Then the response status should be 200
    And the response field "username" should be "alice"

  @guards
  Scenario: Auth NestJS guard enforces the configured audience
    Given a configured container Keycloak adapter
    And a Nest application expecting the audience "other-client"
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Auth NestJS guard with remote introspection rejects a logged out session
    Given a configured container Keycloak adapter
    And a Nest application with remote introspection
    And I create a user with username "remoteguard" and password "Pass-123a"
    And I have a valid token for "remoteguard" with password "Pass-123a"
    When I call GET "/demo/me" with the access token
    Then the response status should be 200
    When I log out with the refresh token
    And I call GET "/demo/me" with the access token
    Then the response status should be 401

  @guards
  Scenario: Auth NestJS guards registered for the mock reject expired and malformed credentials
    Given a configured mock Keycloak adapter
    And a Nest application protected by the Keycloak mock guards
    When I call GET "/demo/me" without a token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_MISSING_TOKEN"
    Given a mock access token with the defect "expired"
    When I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_TOKEN_EXPIRED"
    When I call GET "/demo/me" with the token "garbage"
    Then the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Auth NestJS guards registered for the mock reject a token without a subject as unauthenticated
    Given a configured mock Keycloak adapter
    And a Nest application protected by the Keycloak mock guards
    And a mock access token with the defect "no-subject"
    When I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Auth NestJS guards registered for the mock enforce roles scopes and client roles
    Given a configured mock Keycloak adapter
    And a Nest application protected by the Keycloak mock guards
    And a mock access token with the realm roles "auditor", the client roles "reports:read" and the scopes "openid,email,profile"
    When I call GET "/demo/any-role" with the access token
    Then the response status should be 200
    When I call GET "/demo/client-role" with the access token
    Then the response status should be 200
    When I call GET "/demo/all-roles" with the access token
    Then the response status should be 403
    And the missing all of roles should be "admin,user"
    When I call GET "/demo/missing-scope" with the access token
    Then the missing scopes should be "reports:write"
