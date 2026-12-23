@needs-keycloak @needs-envoy
Feature: Keycloak Authentication Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter.feature against a real Keycloak 26 container with the archinest realm imported.
  Differences from ArchiPy: ArchiNest has one asynchronous KeycloakAdapter, so the sync and async dimension is gone. The via column is ArchiPy's: direct reaches Keycloak, envoy goes through the pass-through listener of the Envoy gateway.
  Like ArchiPy redis_adapter.feature, scenarios that both the real adapter and the KeycloakMock can run use the adapter_type column with the values container and mock.
  The realm scenarios read and update the imported archinest realm instead of creating one per example.
  Not ported: realm signing key rotation, cache clearing, admin client thread checks and the config repr check, because ArchiNest has no equivalent surface.
  The mock only scenarios (refresh token rotation, health and reset, token defects and audience) and the scenarios that drive the real adapter against a local fake HTTP server (status code error mapping, JWKS fetch count, outage and admin token refresh) follow the scenarios mirrored from ArchiPy.

  @realms
  Scenario Outline: Basic realm and client operations
    Given a configured container Keycloak adapter via <via>
    When I read the realm configuration
    Then the realm "archinest" should exist
    And the realm should publish signing keys
    And the client "archinest-app" should be found by its client id

    Examples:
      | via    |
      | direct |
      | envoy  |

  @realms
  Scenario Outline: Realm update
    Given a configured container Keycloak adapter via <via>
    When I update the realm display name to "<new_display_name>"
    Then the realm should have display name "<new_display_name>"

    Examples:
      | new_display_name   | via    |
      | Updated Display    | direct |
      | Updated Display    | envoy  |
      | Second Update Name | direct |

  @tokens
  Scenario Outline: User authentication flow
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I create a user with username "<username>" and password "<password>"
    And I request a token with username "<username>" and password "<password>"
    Then the user creation should succeed
    And the user token request should succeed
    And the token response should contain "access_token" and "refresh_token"

    Examples:
      | adapter_type | username       | password  | via    |
      | container    | testuser       | Pass-123a | direct |
      | container    | testuser-envoy | Pass-123a | envoy  |
      | container    | asyncuser      | Async-123 | direct |
      | mock         | testuser       | Pass-123a | direct |
      | mock         | asyncuser      | Async-123 | direct |

  @tokens
  Scenario Outline: Token operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I refresh the token
    Then the token refresh should succeed
    And the token response should contain "access_token" and "refresh_token"

    Examples:
      | adapter_type | username       | password  | via    |
      | container    | testuser       | Pass-123a | direct |
      | container    | testuser-envoy | Pass-123a | envoy  |
      | container    | asyncuser      | Async-123 | direct |
      | mock         | testuser       | Pass-123a | direct |
      | mock         | asyncuser      | Async-123 | direct |

  @users
  Scenario Outline: User information operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>" and scope "openid"
    When I request user info with the token
    Then the user info request should succeed
    And the user info should contain "sub" and "preferred_username"

    Examples:
      | adapter_type | username       | password  | via    |
      | container    | testuser       | Pass-123a | direct |
      | container    | testuser-envoy | Pass-123a | envoy  |
      | container    | asyncuser      | Async-123 | direct |
      | mock         | testuser       | Pass-123a | direct |
      | mock         | asyncuser      | Async-123 | direct |

  @users
  Scenario: User info without the openid scope is refused
    Given a configured container Keycloak adapter
    And I create a user with username "noopenid" and password "Pass-123a"
    And I have a valid token for "noopenid" with password "Pass-123a" and scope "profile"
    When I request user info with the token
    Then the operation should fail with KeycloakInsufficientPermissionsError

  @tokens
  Scenario Outline: Token validation
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I validate the token
    Then the token validation should succeed
    And the validated user should be named "<username>"

    Examples:
      | adapter_type | username       | password  | via    |
      | container    | testuser       | Pass-123a | direct |
      | container    | testuser-envoy | Pass-123a | envoy  |
      | container    | asyncuser      | Async-123 | direct |
      | mock         | testuser       | Pass-123a | direct |
      | mock         | asyncuser      | Async-123 | direct |

  @tokens
  Scenario: Local token checks report a Keycloak outage as unavailable
    Given a configured container Keycloak adapter
    And I create a user with username "outageuser" and password "Pass-123a"
    And I have a valid token for "outageuser" with password "Pass-123a"
    Then an adapter pointing at an unreachable Keycloak reports "KEYCLOAK_UNAVAILABLE" when validating the token

  @tokens
  Scenario: Forged tokens are mapped to an error
    Given a configured container Keycloak adapter
    Then reading the claims of a token signed by an unknown key is mapped to "KEYCLOAK_INVALID_TOKEN"
    And reading a token that is not a JWT is mapped to "KEYCLOAK_INVALID_TOKEN"
    And reading a tampered token is mapped to "KEYCLOAK_INVALID_TOKEN"

  @tokens
  Scenario: Local token checks enforce the configured issuer, audience and token type
    Given a configured container Keycloak adapter
    And I create a user with username "claimsuser" and password "Pass-123a"
    And I have a valid token for "claimsuser" with password "Pass-123a"
    Then an adapter expecting EXPECTED_ISSUER "https://evil.example" rejects the access token
    And an adapter expecting EXPECTED_AUDIENCE "other-client" rejects the access token
    And an adapter expecting the issuer of the token accepts the access token
    And an adapter expecting EXPECTED_AUDIENCE "archinest-app" accepts the access token
    And the refresh token is rejected as a bearer token
    And the ID token is rejected as a bearer token

  @tokens
  Scenario Outline: Remote introspection notices a revoked session
    Given a configured <adapter_type> Keycloak adapter
    And I create a user with username "remoteuser" and password "Pass-123a"
    And I have a valid token for "remoteuser" with password "Pass-123a"
    When I log out with the refresh token
    Then the local validation of the token should still succeed
    And the remote validation of the token should fail with KeycloakInvalidTokenError

    Examples:
      | adapter_type |
      | container    |
      | mock         |

  @users
  Scenario Outline: User retrieval operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I retrieve the user by id
    And I retrieve the user by username "<username>"
    Then the retrieved users should match the created user
    And retrieving the username "<missing>" should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username      | password  | missing       | via    |
      | container    | getuser       | Pass-123a | nobody-here   | direct |
      | container    | getuser-envoy | Pass-123a | nobody-here   | envoy  |
      | container    | otheruser     | Async-123 | ghost-account | direct |
      | mock         | getuser       | Pass-123a | nobody-here   | direct |
      | mock         | otheruser     | Async-123 | ghost-account | direct |

  @users
  Scenario Outline: Email-based user retrieval
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I create a user with username "<username>" and email "<email>"
    Then the user should be retrievable by the email "<email>"
    And retrieving the email "<missing>" should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username        | email                       | missing            | via    |
      | container    | emailuser       | emailuser@example.com       | nobody@example.com | direct |
      | container    | emailuser-envoy | emailuser-envoy@example.com | nobody@example.com | envoy  |
      | mock         | emailuser       | emailuser@example.com       | nobody@example.com | direct |

  @roles
  Scenario Outline: Realm role management
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I create the realm role "<role>" with description "<description>"
    And I assign the realm role "<role>" to the user
    Then the realm role "<role>" should have description "<description>"
    And the user should have the realm role "<role>"
    And the token of the user should carry the realm role "<role>"
    And creating the realm role "<role>" again should fail with KeycloakResourceExistsError
    When I unassign the realm role "<role>" from the user
    Then the user should not have the realm role "<role>"
    And deleting the realm role "<role>" should leave it not found

    Examples:
      | adapter_type | username       | password  | role               | description   | via    |
      | container    | roleuser       | Pass-123a | bdd-realm-r1       | Temporary one | direct |
      | container    | roleuser-envoy | Pass-123a | bdd-realm-r1-envoy | Temporary one | envoy  |
      | mock         | roleuser       | Pass-123a | bdd-realm-r1       | Temporary one | direct |

  @roles
  Scenario Outline: Client role management
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I create the client role "<role>" in the client "archinest-app"
    And I assign the client role "<role>" of "archinest-app" to the user
    Then the client "archinest-app" should list the role "<role>"
    And the token of the user should carry the client role "<role>" of "archinest-app"
    When I unassign the client role "<role>" of "archinest-app" from the user
    Then the user should have no client roles for "archinest-app"
    And listing the roles of the client "no-such-client" should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username         | password  | role               | via    |
      | container    | crroleuser       | Pass-123a | bdd-client-1       | direct |
      | container    | crroleuser-envoy | Pass-123a | bdd-client-1-envoy | envoy  |
      | mock         | crroleuser       | Pass-123a | bdd-client-1       | direct |

  @users
  Scenario Outline: User search operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and email "<username>@example.com"
    When I search users with "<term>"
    Then the search results should contain the user
    And counting users with exact username "<username>" should return 1
    And searching users with exact username "<missing>" should return nothing

    Examples:
      | adapter_type | username         | term  | missing        | via    |
      | container    | searchable       | searc | not-searchable | direct |
      | container    | searchable-envoy | searc | not-searchable | envoy  |
      | mock         | searchable       | searc | not-searchable | direct |

  @users
  Scenario Outline: User update operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I update the user first name to "<first_name>" and attribute team to "<team>"
    Then the user first name should be "<first_name>"
    And the user attribute team should be "<team>"
    And creating another user with the username "<username>" should fail with KeycloakResourceExistsError

    Examples:
      | adapter_type | username         | password  | first_name | team | via    |
      | container    | updateuser       | Pass-123a | Robert     | red  | direct |
      | container    | updateuser-envoy | Pass-123a | Robert     | red  | envoy  |
      | mock         | updateuser       | Pass-123a | Robert     | red  | direct |

  @users
  Scenario Outline: Password reset operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I set the password of the user to "<new_password>"
    Then logging in with the password "<new_password>" should succeed
    And logging in with the password "<password>" should fail with KeycloakInvalidCredentialsError
    When I disable the user
    Then logging in with the password "<new_password>" should fail with KeycloakInvalidCredentialsError
    When I enable the user
    Then logging in with the password "<new_password>" should succeed
    When I reset the password of the user to the temporary "<temporary>"
    Then the user should have a password credential

    Examples:
      | adapter_type | username        | password  | new_password | temporary | via    |
      | container    | resetuser       | Pass-123a | Fresh-456b   | Temp-789c | direct |
      | container    | resetuser-envoy | Pass-123a | Fresh-456b   | Temp-789c | envoy  |
      | mock         | resetuser       | Pass-123a | Fresh-456b   | Temp-789c | direct |

  @sessions
  Scenario Outline: Session management
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    Then the user should have an active session
    And the client "archinest-app" should list the session of the user
    When I delete the session of the token
    Then the introspection of the token should be inactive
    When I log in again with password "<password>" and end every session of the user
    Then the user should have no sessions

    Examples:
      | adapter_type | username          | password  | via    |
      | container    | sessionuser       | Pass-123a | direct |
      | container    | sessionuser-envoy | Pass-123a | envoy  |
      | mock         | sessionuser       | Pass-123a | direct |

  @tokens
  Scenario Outline: Logout operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I log out with the refresh token
    Then refreshing the logged out token should fail with KeycloakInvalidCredentialsError
    And the introspection of the token should be inactive

    Examples:
      | adapter_type | username         | password  | via    |
      | container    | logoutuser       | Pass-123a | direct |
      | container    | logoutuser-envoy | Pass-123a | envoy  |
      | mock         | logoutuser       | Pass-123a | direct |

  @tokens
  Scenario Outline: Client credentials token
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I request a client credentials token
    Then the client credentials token should belong to "service-account-archinest-app"

    Examples:
      | adapter_type | via    |
      | container    | direct |
      | container    | envoy  |
      | mock         | direct |

  @health
  Scenario: Health checks report the Keycloak state
    Given a configured container Keycloak adapter
    Then the health check should report "up" with the issuer of the realm
    And an adapter pointing at an unreachable Keycloak reports health "down"
    And the discovery document and the JWKS should be published

  @admin
  Scenario: Admin credentials
    Given a configured container Keycloak adapter
    Then an adapter using the master admin user and password can read the realm
    And an adapter with a wrong admin secret fails with code "KEYCLOAK_ERROR" and status 500

  @mock
  Scenario: Token operations rotate the refresh token
    Given a configured mock Keycloak adapter
    And I create a user with username "rotator" and password "Pass-123a"
    And I have a valid token for "rotator" with password "Pass-123a"
    When I refresh the token
    Then the token refresh should succeed
    And refreshing the previous refresh token should fail with KeycloakInvalidCredentialsError

  @users
  Scenario Outline: Wrong passwords and disabled users are rejected
    Given a configured <adapter_type> Keycloak adapter
    And I create a user with username "lockeduser" and password "Pass-123a"
    Then logging in with the password "wrong" should fail with KeycloakInvalidCredentialsError
    When I disable the user
    Then logging in with the password "Pass-123a" should fail with KeycloakInvalidCredentialsError
    When I enable the user
    And I set the password of the user to "Fresh-456b"
    Then logging in with the password "Fresh-456b" should succeed
    And creating another user with the username "lockeduser" should fail with KeycloakResourceExistsError
    And retrieving the username "nobody" should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type |
      | container    |
      | mock         |

  @mock
  Scenario: Health checks and reset
    Given a configured mock Keycloak adapter
    And I create a user with username "resetuser" and password "Pass-123a"
    Then the mock health should be "up"
    When I mark the mock unhealthy
    Then the mock health should be "down"
    When I reset the mock
    Then the mock should have no users

  @mock
  Scenario Outline: Mock tokens with defects are rejected
    Given a configured mock Keycloak adapter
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
    Given a configured mock Keycloak adapter
    And a mock access token for the audience "billing"
    Then validating the token for the audience "billing" should succeed
    And validating the token for the audience "shipping" should fail with KeycloakInvalidTokenError

  @http
  Scenario Outline: Keycloak errors map by status code and expose the upstream message only for 4xx
    Given a fake Keycloak server
    When a Keycloak error with status <status> and message "<message>" is mapped for operation "<operation>"
    Then the mapped error has code "<code>" and <exposure> the upstream message
    And the mapped error is a <error>

    Examples:
      | operation   | status | message                              | error                                | code                              | exposure |
      | create_user | 409    | User exists with same username       | KeycloakResourceExistsError          | KEYCLOAK_RESOURCE_EXISTS          | exposes  |
      | update_user | 409    | Conflict detected                    | KeycloakConflictError                | KEYCLOAK_CONFLICT                 | exposes  |
      | get_user    | 400    | invalid email                        | KeycloakBadRequestError              | KEYCLOAK_BAD_REQUEST              | exposes  |
      | get_user    | 403    | not allowed                          | KeycloakInsufficientPermissionsError | KEYCLOAK_INSUFFICIENT_PERMISSIONS | exposes  |
      | get_user    | 404    | User not found                       | KeycloakResourceNotFoundError        | KEYCLOAK_RESOURCE_NOT_FOUND       | exposes  |
      | get_user    | 429    | Too many requests                    | KeycloakRateLimitedError             | KEYCLOAK_RATE_LIMITED             | hides    |
      | get_user    | 500    | invalid jdbc:postgresql://db:5432/kc | KeycloakInternalError                | KEYCLOAK_ERROR                    | hides    |
      | get_user    | 502    | upstream client connect error        | KeycloakUnavailableError             | KEYCLOAK_UNAVAILABLE              | hides    |
      | get_user    | 503    | role cache unavailable               | KeycloakUnavailableError             | KEYCLOAK_UNAVAILABLE              | hides    |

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
