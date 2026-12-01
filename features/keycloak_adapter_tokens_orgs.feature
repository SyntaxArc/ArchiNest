@needs-keycloak
Feature: Keycloak Tokens, Organizations and Role Management Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_tokens_orgs.feature against a real Keycloak 26 container.
  ArchiNest has no organizations resource, so the organization scenarios are replaced by one scenario that states the absence and checks that tokens carry no organization claim.
  Roles are addressed by name only; roles by id, composites and management permissions do not exist in ArchiNest and are not ported.
  Token info retrieval reads the claims through AuthenticatedUser instead of ArchiPy's token info dictionaries.

  @tokens
  Scenario Outline: Token introspection
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    Then the introspection of the token should be active for "<username>"
    And the introspection of the garbage token "not-a-token" should be inactive
    When I revoke the refresh token
    Then refreshing the revoked token should fail with KeycloakInvalidCredentialsError

    Examples:
      | username   | password  |
      | introuser  | Pass-123a |

  @tokens
  Scenario Outline: Token info retrieval
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I validate the token
    Then the validated user should expose the identity "<username>" and the email "<username>@example.com"
    And the validated user should have a session id and an expiry in the future
    And the validated user actor id should equal the subject of the user

    Examples:
      | username  | password  |
      | infouser  | Pass-123a |

  @roles
  Scenario: Role permission checking
    Given a configured Keycloak adapter
    And I have a valid token for "alice" with password "alice-pass"
    When I validate the token
    Then the validated user should have the realm role "user"
    And the validated user should not have the realm role "admin"
    And the validated user should have the client role "reports:read" of "archinest-app"
    And the validated user should have any of the roles "admin,user"
    And the validated user should have all of the roles "user,reports:read" for the client "archinest-app"
    And the validated user should not have all of the roles "user,admin"
    And the validated user should have the scope "email"

  @roles
  Scenario Outline: Role removal operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I create the realm role "<realm_role>" with description "removable"
    And I create the client role "<client_role>" in the client "archinest-app"
    When I assign the realm role "<realm_role>" to the user
    And I assign the client role "<client_role>" of "archinest-app" to the user
    Then the user should have the realm role "<realm_role>"
    When I unassign the realm role "<realm_role>" from the user
    And I unassign the client role "<client_role>" of "archinest-app" from the user
    Then the user should not have the realm role "<realm_role>"
    And the user should have no client roles for "archinest-app"
    And assigning the unknown realm role "no-such-role" should fail with KeycloakResourceNotFoundError

    Examples:
      | username   | password  | realm_role  | client_role |
      | removeuser | Pass-123a | bdd-remove-r | bdd-remove-c |

  @roles
  Scenario Outline: Role listing and search
    Given a configured Keycloak adapter
    When I create the realm role "<role>" with description "searchable role"
    Then listing realm roles with the search "<role>" should return only "<role>"
    And listing realm roles should include "admin" and "user"
    And reading the realm role "no-such-role-anywhere" should fail with KeycloakResourceNotFoundError

    Examples:
      | role           |
      | bdd-listed-one |

  @users
  Scenario Outline: User deletion operations
    Given a configured Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I delete the user
    Then reading the deleted user should fail with KeycloakResourceNotFoundError
    And logging in with the password "<password>" should fail with KeycloakInvalidCredentialsError

    Examples:
      | username   | password  |
      | deleteuser | Pass-123a |

  @organizations
  Scenario: Organizations are not part of the ArchiNest adapter
    Given a configured Keycloak adapter
    And I have a valid token for "alice" with password "alice-pass" and scope "openid"
    Then the adapter should expose no organizations resource
    And the access token should carry no organization claim
