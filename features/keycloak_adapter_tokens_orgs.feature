@needs-keycloak @needs-envoy
Feature: Keycloak Tokens, Organizations and Role Management Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_tokens_orgs.feature against a real Keycloak 26 container.
  The organization scenarios use the configured realm with organizations enabled instead of creating a realm and a client per example, and each organization gets one domain.
  The via column is ArchiPy's: direct reaches Keycloak, envoy goes through the pass-through listener of the Envoy gateway.
  Token info retrieval reads the claims through AuthenticatedUser instead of ArchiPy's token info dictionaries.

  @tokens
  Scenario Outline: Token introspection
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    Then the introspection of the token should be active for "<username>"
    And the introspection of the garbage token "not-a-token" should be inactive
    When I revoke the refresh token
    Then refreshing the revoked token should fail with KeycloakInvalidCredentialsError

    Examples:
      | username        | password  | via    |
      | introuser       | Pass-123a | direct |
      | introuser-envoy | Pass-123a | envoy  |

  @tokens
  Scenario Outline: Token info retrieval
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    And I have a valid token for "<username>" with password "<password>"
    When I validate the token
    Then the validated user should expose the identity "<username>" and the email "<username>@example.com"
    And the validated user should have a session id and an expiry in the future
    And the validated user actor id should equal the subject of the user

    Examples:
      | username       | password  | via    |
      | infouser       | Pass-123a | direct |
      | infouser-envoy | Pass-123a | envoy  |

  @roles
  Scenario Outline: Role permission checking
    Given a configured container Keycloak adapter via <via>
    And I have a valid token for "alice" with password "alice-pass"
    When I validate the token
    Then the validated user should have the realm role "user"
    And the validated user should not have the realm role "admin"
    And the validated user should have the client role "reports:read" of "archinest-app"
    And the validated user should have any of the roles "admin,user"
    And the validated user should have all of the roles "user,reports:read" for the client "archinest-app"
    And the validated user should not have all of the roles "user,admin"
    And the validated user should have the scope "email"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @roles
  Scenario Outline: Role removal operations
    Given a configured container Keycloak adapter via <via>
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
      | username         | password  | realm_role         | client_role        | via    |
      | removeuser       | Pass-123a | bdd-remove-r       | bdd-remove-c       | direct |
      | removeuser-envoy | Pass-123a | bdd-remove-r-envoy | bdd-remove-c-envoy | envoy  |

  @roles
  Scenario Outline: Role listing and search
    Given a configured container Keycloak adapter
    When I create the realm role "<role>" with description "searchable role"
    Then listing realm roles with the search "<role>" should return only "<role>"
    And listing realm roles should include "admin" and "user"
    And reading the realm role "no-such-role-anywhere" should fail with KeycloakResourceNotFoundError

    Examples:
      | role           |
      | bdd-listed-one |

  @users
  Scenario Outline: User deletion operations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a user with username "<username>" and password "<password>"
    When I delete the user
    Then reading the deleted user should fail with KeycloakResourceNotFoundError
    And logging in with the password "<password>" should fail with KeycloakInvalidCredentialsError

    Examples:
      | adapter_type | username         | password  | via    |
      | container    | deleteuser       | Pass-123a | direct |
      | container    | deleteuser-envoy | Pass-123a | envoy  |
      | mock         | deleteuser       | Pass-123a | direct |

  @organizations
  Scenario Outline: Organization create get update and delete
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I enable organization of the realm
    When I create an organization with name "<org_name>" and alias "<org_alias>"
    Then the organization creation should succeed
    And the organization "<org_name>" should exist
    And the organization should have alias "<org_alias>"
    When I get all organizations
    Then the organizations list should contain organization "<org_name>"
    When I get organizations with search "<org_name>"
    Then the organizations list should contain organization "<org_name>"
    When I update the organization name to "<org_display_name>"
    Then the organization update should succeed
    And the organization should have name "<org_display_name>"
    When I delete the organization
    Then the organization deletion should succeed

    Examples:
      | adapter_type | org_name       | org_alias            | org_display_name | via    |
      | container    | test-org       | test-org-alias       | Test Org Display | direct |
      | container    | test-org-envoy | test-org-alias-envoy | Test Org Display | envoy  |
      | mock         | test-org       | test-org-alias       | Test Org Display | direct |

  @organizations
  Scenario Outline: Organization members add and remove
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I enable organization of the realm
    And I create a user with username "<username>" and password "<password>"
    And I create an organization with name "<org_name>" and alias "<org_alias>"
    When I add user "<username>" to the organization
    Then the organization add member should succeed
    When I get organization members
    Then the organization should have 1 member
    When I get organizations for user "<username>"
    Then the user organizations list should contain organization "<org_name>"
    When I remove user "<username>" from the organization
    Then the organization remove member should succeed
    When I get organization members count
    Then the organization members count should be 0
    When I get organizations for user "<username>"
    Then the user organizations list should not contain organization "<org_name>"

    Examples:
      | adapter_type | username      | password  | org_name        | org_alias         | via    |
      | container    | orguser       | Pass-123a | test-org1       | test-alias1       | direct |
      | container    | orguser-envoy | Pass-123a | test-org1-envoy | test-alias1-envoy | envoy  |
      | mock         | orguser       | Pass-123a | test-org1       | test-alias1       | direct |

  @organizations
  Scenario Outline: Organization identity providers, counts, members and invitations
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I enable organization of the realm
    And I create a user with username "<username>" and password "<password>"
    And I create an organization with name "<org_name>" and alias "<org_alias>"
    When I create the identity provider "<idp_alias>"
    And I link the identity provider "<idp_alias>" to the organization
    Then the organization lists the identity provider "<idp_alias>" and returns it by alias
    When I enable auto membership for the identity provider "<idp_alias>" of the organization
    And I unlink the identity provider "<idp_alias>" from the organization
    Then the organization no longer lists the identity provider "<idp_alias>"
    And the organization count includes the organization and a search for it counts 1
    When I add user "<username>" to the organization
    Then the organization returns member "<username>" by id and accepts a membership type change
    And the organization has no invitations and an unknown invitation is not found

    Examples:
      | adapter_type | username           | password  | org_name        | org_alias         | idp_alias     | via    |
      | container    | orgextrauser       | Pass-123a | extra-org       | extra-alias       | ext-idp       | direct |
      | container    | orgextrauser-envoy | Pass-123a | extra-org-envoy | extra-alias-envoy | ext-idp-envoy | envoy  |
      | mock         | orgextrauser       | Pass-123a | extra-org       | extra-alias       | ext-idp       | direct |

  @organizations
  Scenario Outline: Organization groups, group members and role mappings
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I enable organization of the realm
    And I create a user with username "<username>" and password "<password>"
    And I create an organization with name "<org_name>" and alias "<org_alias>"
    When I create the organization group "<group_name>" and the subgroup "<child_name>"
    Then the organization groups report their ids and are found by path, list and children
    When I add user "<username>" to the organization
    And I add user "<username>" to the organization group and assign realm role "offline_access"
    Then the organization group lists member "<username>" and role "offline_access" in every role view
    When I remove the role and the member, then update and delete the organization group
    Then the organization group was renamed, emptied and no longer exists

    Examples:
      | adapter_type | username           | password  | org_name      | org_alias       | group_name | child_name     | via    |
      | container    | orggroupuser       | Pass-123a | grp-org       | grp-alias       | team       | team-sub       | direct |
      | container    | orggroupuser-envoy | Pass-123a | grp-org-envoy | grp-alias-envoy | team-envoy | team-sub-envoy | envoy  |
      | mock         | orggroupuser       | Pass-123a | grp-org       | grp-alias       | team       | team-sub       | direct |

  @roles
  Scenario Outline: Roles addressed by id with composites and management permissions
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create a realm role named "<role>" with description "Parent"
    And I create a realm role named "<child>" with description "Child"
    When I update the role "<role>" by its id and add "<child>" as a composite
    Then the role "<role>" by id has description "updated" and lists "<child>" as composite
    And the management permissions of the role "<role>" by id are readable or report the disabled feature
    When I remove "<child>" from the composite "<role>" and delete the role "<role>" by its id
    Then the composite was removed and the role no longer exists by id

    Examples:
      | adapter_type | role              | child            | via    |
      | container    | byid-parent-cont  | byid-child-cont  | direct |
      | container    | byid-parent-envoy | byid-child-envoy | envoy  |
      | mock         | byid-parent-mock  | byid-child-mock  | direct |

  @roles
  Scenario Outline: Role mappings of users and groups and scope mappings of clients and client scopes
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I create a user with username "<username>" and password "<password>"
    When I create the realm role "<realm_role>" and the client role "<client_role>" of client "<client_name>"
    Then the user "<username>" gets, lists and loses the realm and client roles through role mappings
    And the group "<group>" lists the role mappings it lacked before
    And the client scope "<scope>" and the client map scopes to the realm and client roles

    Examples:
      | adapter_type | client_name      | username      | password  | realm_role      | client_role     | group           | scope           | via    |
      | container    | map-client-cont  | mapuser-cont  | Pass-123a | map-rrole-cont  | map-crole-cont  | map-group-cont  | map-scope-cont  | direct |
      | container    | map-client-envoy | mapuser-envoy | Pass-123a | map-rrole-envoy | map-crole-envoy | map-group-envoy | map-scope-envoy | envoy  |
      | mock         | map-client-mock  | mapuser-mock  | Pass-123a | map-rrole-mock  | map-crole-mock  | map-group-mock  | map-scope-mock  | direct |
