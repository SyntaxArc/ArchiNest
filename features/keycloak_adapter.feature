@needs-keycloak
Feature: Keycloak Authentication Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter.feature against a real Keycloak 26 container with the archinest realm imported.
  Differences from ArchiPy: ArchiNest has one asynchronous KeycloakAdapter, so the sync and async dimension and the envoy dimension are gone.
  The adapter is bound to one realm and cannot create realms, so realm scenarios read and update the imported archinest realm instead.
  Not ported: realm signing key rotation, cache clearing, admin client thread checks and the config repr check, because ArchiNest has no equivalent surface.
  The JWKS fetch count, admin token refresh and status code error mapping scenarios run against a local fake server in keycloak_mock.feature.

  @realms
  Scenario: Basic realm and client operations
    Given a configured Keycloak adapter
    When I read the realm configuration
    Then the realm "archinest" should exist
    And the realm should publish signing keys
    And the client "archinest-app" should be found by its client id

  @realms
  Scenario Outline: Realm update
    Given a configured Keycloak adapter
    When I update the realm display name to "<new_display_name>"
    Then the realm should have display name "<new_display_name>"

    Examples:
      | new_display_name   |
      | Updated Display    |
      | Second Update Name |

  @tokens
  Scenario Outline: User authentication flow
    Given a configured Keycloak adapter
    When I create a user with username "<username>" and password "<password>"
    And I request a token with username "<username>" and password "<password>"
    Then the user creation should succeed
    And the user token request should succeed
    And the token response should contain "access_token" and "refresh_token"

    Examples:
      | username  | password  |
      | testuser  | Pass-123a |
      | asyncuser | Async-123 |

  @tokens
  Scenario Outline: Token operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I refresh the token
    Then the token refresh should succeed
    And the token response should contain "access_token" and "refresh_token"

    Examples:
      | username  | password  |
      | testuser  | Pass-123a |
      | asyncuser | Async-123 |

  @users
  Scenario Outline: User information operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>" and scope "openid"
    When I request user info with the token
    Then the user info request should succeed
    And the user info should contain "sub" and "preferred_username"

    Examples:
      | username  | password  |
      | testuser  | Pass-123a |
      | asyncuser | Async-123 |

  @users
  Scenario: User info without the openid scope is refused
    Given a configured Keycloak adapter
    And I create a user with username "noopenid" and password "Pass-123a"
    And I have a valid token for "noopenid" with password "Pass-123a" and scope "profile"
    When I request user info with the token
    Then the operation should fail with KeycloakInsufficientPermissionsError

  @tokens
  Scenario Outline: Token validation
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I validate the token
    Then the token validation should succeed
    And the validated user should be named "<username>"

    Examples:
      | username  | password  |
      | testuser  | Pass-123a |
      | asyncuser | Async-123 |

  @tokens
  Scenario: Local token checks report a Keycloak outage as unavailable
    Given a configured Keycloak adapter
    And I create a user with username "outageuser" and password "Pass-123a"
    And I have a valid token for "outageuser" with password "Pass-123a"
    Then an adapter pointing at an unreachable Keycloak reports "KEYCLOAK_UNAVAILABLE" when validating the token

  @tokens
  Scenario: Forged tokens are mapped to an error
    Given a configured Keycloak adapter
    Then reading the claims of a token signed by an unknown key is mapped to "KEYCLOAK_INVALID_TOKEN"
    And reading a token that is not a JWT is mapped to "KEYCLOAK_INVALID_TOKEN"
    And reading a tampered token is mapped to "KEYCLOAK_INVALID_TOKEN"

  @tokens
  Scenario: Local token checks enforce the configured issuer, audience and token type
    Given a configured Keycloak adapter
    And I create a user with username "claimsuser" and password "Pass-123a"
    And I have a valid token for "claimsuser" with password "Pass-123a"
    Then an adapter expecting EXPECTED_ISSUER "https://evil.example" rejects the access token
    And an adapter expecting EXPECTED_AUDIENCE "other-client" rejects the access token
    And an adapter expecting the issuer of the token accepts the access token
    And an adapter expecting EXPECTED_AUDIENCE "archinest-app" accepts the access token
    And the refresh token is rejected as a bearer token
    And the ID token is rejected as a bearer token

  @tokens
  Scenario: Remote introspection notices a revoked session
    Given a configured Keycloak adapter
    And I create a user with username "remoteuser" and password "Pass-123a"
    And I have a valid token for "remoteuser" with password "Pass-123a"
    When I log out with the refresh token
    Then the local validation of the token should still succeed
    And the remote validation of the token should fail with KeycloakInvalidTokenError

  @users
  Scenario Outline: User retrieval operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I retrieve the user by id
    And I retrieve the user by username "<username>"
    Then the retrieved users should match the created user
    And retrieving the username "<missing>" should fail with KeycloakResourceNotFoundError

    Examples:
      | username  | password  | missing        |
      | getuser   | Pass-123a | nobody-here    |
      | otheruser | Async-123 | ghost-account  |

  @users
  Scenario Outline: Email-based user retrieval
    Given a configured Keycloak adapter
    When I create a user with username "<username>" and email "<email>"
    Then the user should be retrievable by the email "<email>"
    And retrieving the email "<missing>" should fail with KeycloakResourceNotFoundError

    Examples:
      | username   | email                 | missing            |
      | emailuser  | emailuser@example.com | nobody@example.com |

  @roles
  Scenario Outline: Realm role management
    Given a configured Keycloak adapter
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
      | username | password  | role         | description   |
      | roleuser | Pass-123a | bdd-realm-r1 | Temporary one |

  @roles
  Scenario Outline: Client role management
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I create the client role "<role>" in the client "archinest-app"
    And I assign the client role "<role>" of "archinest-app" to the user
    Then the client "archinest-app" should list the role "<role>"
    And the token of the user should carry the client role "<role>" of "archinest-app"
    When I unassign the client role "<role>" of "archinest-app" from the user
    Then the user should have no client roles for "archinest-app"
    And listing the roles of the client "no-such-client" should fail with KeycloakResourceNotFoundError

    Examples:
      | username   | password  | role         |
      | crroleuser | Pass-123a | bdd-client-1 |

  @users
  Scenario Outline: User search operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and email "<username>@example.com"
    When I search users with "<term>"
    Then the search results should contain the user
    And counting users with exact username "<username>" should return 1
    And searching users with exact username "<missing>" should return nothing

    Examples:
      | username   | term  | missing       |
      | searchable | searc | not-searchable |

  @users
  Scenario Outline: User update operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I update the user first name to "<first_name>" and attribute team to "<team>"
    Then the user first name should be "<first_name>"
    And the user attribute team should be "<team>"
    And creating another user with the username "<username>" should fail with KeycloakResourceExistsError

    Examples:
      | username   | password  | first_name | team |
      | updateuser | Pass-123a | Robert     | red  |

  @users
  Scenario Outline: Password reset operations
    Given a configured Keycloak adapter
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
      | username  | password  | new_password | temporary  |
      | resetuser | Pass-123a | Fresh-456b   | Temp-789c  |

  @sessions
  Scenario Outline: Session management
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    Then the user should have an active session
    And the client "archinest-app" should list the session of the user
    When I delete the session of the token
    Then the introspection of the token should be inactive
    When I log in again with password "<password>" and end every session of the user
    Then the user should have no sessions

    Examples:
      | username    | password  |
      | sessionuser | Pass-123a |

  @tokens
  Scenario Outline: Logout operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I log out with the refresh token
    Then refreshing the logged out token should fail with KeycloakInvalidCredentialsError
    And the introspection of the token should be inactive

    Examples:
      | username   | password  |
      | logoutuser | Pass-123a |

  @tokens
  Scenario: Client credentials token
    Given a configured Keycloak adapter
    When I request a client credentials token
    Then the client credentials token should belong to "service-account-archinest-app"

  @health
  Scenario: Health checks report the Keycloak state
    Given a configured Keycloak adapter
    Then the health check should report "up" with the issuer of the realm
    And an adapter pointing at an unreachable Keycloak reports health "down"
    And the discovery document and the JWKS should be published

  @admin
  Scenario: Admin credentials
    Given a configured Keycloak adapter
    Then an adapter using the master admin user and password can read the realm
    And an adapter with a wrong admin secret fails with code "KEYCLOAK_ERROR" and status 500
