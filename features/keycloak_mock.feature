Feature: Keycloak Mock and Fake Server Testing
  As a developer
  I want to test the Keycloak mock, the guards and the adapter error handling without Docker
  So that code written against KeycloakPort can be tested offline

  ArchiPy has a Keycloak adapter test suite that needs a container and no offline equivalent for the mock, so this feature has no ArchiPy file to mirror.
  It reuses the wording of keycloak_adapter.feature against KeycloakMock, and drives the real KeycloakAdapter against a local fake HTTP server for the status code error mapping, JWKS caching, outage and admin token scenarios that ArchiPy covers with its async adapter scenarios.
  The mock maps a token without a subject to KeycloakInvalidTokenError, as the adapter does, and it stores the secret passed when creating a client, as Keycloak does.

  @mock
  Scenario Outline: User authentication flow
    Given a configured Keycloak mock
    When I create a user with username "<username>" and password "<password>"
    And I request a token with username "<username>" and password "<password>"
    Then the user creation should succeed
    And the user token request should succeed
    And the token response should contain "access_token" and "refresh_token"

    Examples:
      | username  | password  |
      | testuser  | Pass-123a |
      | asyncuser | Async-123 |

  @mock
  Scenario: Token operations rotate the refresh token
    Given a configured Keycloak mock
    And I create a user with username "rotator" and password "Pass-123a"
    And I have a valid token for "rotator" with password "Pass-123a"
    When I refresh the token
    Then the token refresh should succeed
    And refreshing the previous refresh token should fail with KeycloakInvalidCredentialsError

  @mock
  Scenario: User information and token validation
    Given a configured Keycloak mock
    And I create a user with username "infouser" and password "Pass-123a"
    And I have a valid token for "infouser" with password "Pass-123a" and scope "openid"
    When I request user info with the token
    Then the user info request should succeed
    And the user info should contain "sub" and "preferred_username"
    When I validate the token
    Then the token validation should succeed
    And the validated user should be named "infouser"

  @mock
  Scenario: Wrong passwords and disabled users are rejected
    Given a configured Keycloak mock
    And I create a user with username "lockeduser" and password "Pass-123a"
    Then logging in with the password "wrong" should fail with KeycloakInvalidCredentialsError
    When I disable the user
    Then logging in with the password "Pass-123a" should fail with KeycloakInvalidCredentialsError
    When I enable the user
    And I set the password of the user to "Fresh-456b"
    Then logging in with the password "Fresh-456b" should succeed
    And creating another user with the username "lockeduser" should fail with KeycloakResourceExistsError
    And retrieving the username "nobody" should fail with KeycloakResourceNotFoundError

  @mock
  Scenario: User retrieval search update and deletion
    Given a configured Keycloak mock
    And I create a user with username "searchable" and email "searchable@example.com"
    Then the user should be retrievable by the email "searchable@example.com"
    When I search users with "searc"
    Then the search results should contain the user
    And counting users with exact username "searchable" should return 1
    When I update the user first name to "Robert" and attribute team to "red"
    Then the user first name should be "Robert"
    When I delete the user
    Then reading the deleted user should fail with KeycloakResourceNotFoundError

  @mock
  Scenario: Realm and client role management
    Given a configured Keycloak mock
    And I create a user with username "roleuser" and password "Pass-123a"
    When I create the realm role "mock-realm-role" with description "Temporary one"
    And I assign the realm role "mock-realm-role" to the user
    Then the token of the user should carry the realm role "mock-realm-role"
    When I create the client role "mock-client-role" in the client "archinest-app"
    And I assign the client role "mock-client-role" of "archinest-app" to the user
    Then the token of the user should carry the client role "mock-client-role" of "archinest-app"
    When I unassign the realm role "mock-realm-role" from the user
    Then the user should not have the realm role "mock-realm-role"
    And creating the realm role "mock-realm-role" again should fail with KeycloakResourceExistsError

  @mock
  Scenario: Group CRUD hierarchy membership and roles
    Given a configured Keycloak mock
    And I create a user with username "groupuser" and password "Pass-123a"
    And I create the realm role "mock-group-role" with description "group role"
    When I create the group "mock-group" and the child group "mock-child"
    And I add the user to the group
    Then the group should have the member
    And the user should belong to the group
    When I assign the realm role "mock-group-role" to the group
    Then the token of the user should carry the realm role "mock-group-role"
    When I remove the user from the group
    Then the group should have no members

  @mock
  Scenario: Session management and logout operations
    Given a configured Keycloak mock
    And I create a user with username "sessionuser" and password "Pass-123a"
    And I have a valid token for "sessionuser" with password "Pass-123a"
    Then the user should have an active session
    And the client "archinest-app" should list the session of the user
    When I log out with the refresh token
    Then refreshing the logged out token should fail with KeycloakInvalidCredentialsError
    And the introspection of the token should be inactive
    And the remote validation of the token should fail with KeycloakInvalidTokenError

  @mock
  Scenario: Client credentials token and clients with secrets
    Given a configured Keycloak mock
    When I request a client credentials token
    Then the client credentials token should belong to "service-account-archinest-app"
    When I create the confidential client "mock-client" with the secret "initial-secret" and service accounts
    Then creating the client "mock-client" again should fail with KeycloakResourceExistsError
    And the secret of the client should be "initial-secret"
    When I regenerate the secret of the client
    Then the secret of the client should differ from "initial-secret"
    And the service account user of the client should be "service-account-mock-client"

  @mock
  Scenario: Required actions and emails are recorded
    Given a configured Keycloak mock
    And I create a user with username "actionuser" and password "Pass-123a"
    When I set the required actions of the user to "UPDATE_PROFILE"
    And I add the required actions "VERIFY_EMAIL,UPDATE_PROFILE" to the user
    Then the user should have exactly the required actions "UPDATE_PROFILE,VERIFY_EMAIL"
    And the required action providers should include "UPDATE_PASSWORD"
    When I send the password reset email and the verify email
    Then the mock should have recorded the email kinds "execute-actions,verify-email"

  @mock
  Scenario: Health checks and reset
    Given a configured Keycloak mock
    And I create a user with username "resetuser" and password "Pass-123a"
    Then the mock health should be "up"
    When I mark the mock unhealthy
    Then the mock health should be "down"
    When I reset the mock
    Then the mock should have no users

  @mock
  Scenario Outline: Mock tokens with defects are rejected
    Given a configured Keycloak mock
    And a mock access token with the defect "<defect>"
    When I validate the token
    Then the operation should fail with <error>

    Examples:
      | defect         | error                     |
      | expired        | KeycloakTokenExpiredError |
      | foreign-issuer | KeycloakInvalidTokenError |
      | wrong-type     | KeycloakInvalidTokenError |
      | no-subject     | KeycloakInvalidTokenError |

  @mock
  Scenario: Mock tokens are checked against the requested audience
    Given a configured Keycloak mock
    And a mock access token for the audience "billing"
    Then validating the token for the audience "billing" should succeed
    And validating the token for the audience "shipping" should fail with KeycloakInvalidTokenError

  @claims
  Scenario Outline: Authenticated user claims
    Given the token claims:
      """
      <claims>
      """
    When the claims are mapped to an authenticated user
    Then the authenticated user outcome should be "<outcome>"

    Examples:
      | claims                                                                                                | outcome                      |
      | {"sub":"u1","preferred_username":"alice","scope":"openid  email","realm_access":{"roles":["admin"]}}  | user:alice:admin:openid,email |
      | {"sub":"u2","realm_access":"nope","resource_access":{"a":"nope","b":{"roles":[1,"ok"]}}}             | user:-::                     |
      | {"preferred_username":"x"}                                                                            | TypeError                    |
      | {"sub":""}                                                                                            | TypeError                    |

  @guards
  Scenario: Guards registered for the mock reject expired and malformed credentials
    Given a configured Keycloak mock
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
  Scenario: Guards registered for the mock reject a token without a subject as unauthenticated
    Given a configured Keycloak mock
    And a Nest application protected by the Keycloak mock guards
    And a mock access token with the defect "no-subject"
    When I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Guards registered for the mock enforce roles scopes and client roles
    Given a configured Keycloak mock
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

  @http
  Scenario Outline: Keycloak errors map by status code and expose the upstream message only for 4xx
    Given a fake Keycloak server
    When a Keycloak error with status <status> and message "<message>" is mapped for the operation "<operation>"
    Then the mapped error is a <error> with code "<code>" and <exposure> the upstream message

    Examples:
      | operation   | status | message                                  | error                              | code                             | exposure |
      | create_user | 409    | User exists with same username           | KeycloakResourceExistsError        | KEYCLOAK_RESOURCE_EXISTS         | exposes  |
      | update_user | 409    | Conflict detected                        | KeycloakConflictError              | KEYCLOAK_CONFLICT                | exposes  |
      | get_user    | 400    | invalid email                            | KeycloakBadRequestError            | KEYCLOAK_BAD_REQUEST             | exposes  |
      | get_user    | 403    | not allowed                              | KeycloakInsufficientPermissionsError | KEYCLOAK_INSUFFICIENT_PERMISSIONS | exposes  |
      | get_user    | 404    | User not found                           | KeycloakResourceNotFoundError      | KEYCLOAK_RESOURCE_NOT_FOUND      | exposes  |
      | get_user    | 429    | Too many requests                        | KeycloakRateLimitedError           | KEYCLOAK_RATE_LIMITED            | hides    |
      | get_user    | 500    | invalid jdbc:postgresql://db:5432/kc     | KeycloakInternalError              | KEYCLOAK_ERROR                   | hides    |
      | get_user    | 502    | upstream client connect error            | KeycloakUnavailableError           | KEYCLOAK_UNAVAILABLE             | hides    |
      | get_user    | 503    | role cache unavailable                   | KeycloakUnavailableError           | KEYCLOAK_UNAVAILABLE             | hides    |

  @http
  Scenario: Local token checks fetch the realm JWKS once and report a Keycloak outage as unavailable
    Given a fake Keycloak server that publishes a signing key
    When 3 tokens signed by that key are validated by one adapter
    Then the JWKS endpoint should have been fetched 1 times
    When the fake Keycloak server is stopped
    Then a new adapter validating a token signed by that key reports "KEYCLOAK_UNAVAILABLE"

  @http
  Scenario Outline: The admin token is shared by concurrent calls and refreshed when rejected
    Given a fake Keycloak server that issues admin tokens valid for <lifetime> seconds
    When <calls> concurrent admin calls run
    Then the admin token endpoint should have been called <token_requests> times

    Examples:
      | lifetime | calls | token_requests |
      | 300      | 1     | 1              |
      | 300      | 5     | 1              |
      | 5        | 5     | 1              |

  @http
  Scenario: A rejected admin token is refreshed once and the call retried
    Given a fake Keycloak server that rejects the first admin token
    When 1 concurrent admin calls run
    Then the admin token endpoint should have been called 2 times
    And the operation should succeed
