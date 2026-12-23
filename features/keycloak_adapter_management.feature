@needs-keycloak
Feature: Keycloak Management Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_management.feature against a real Keycloak 26 container.
  The examples use the configured realm instead of creating a realm and a client per example.
  ArchiPy rejects plain dictionaries for typed inputs; ArchiNest inputs are TypeScript interfaces, so that scenario has no runtime equivalent.

  @groups
  Scenario Outline: Group CRUD hierarchy membership and roles
    Given a configured <adapter_type> Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    And I create the realm role "<role>" with description "group role"
    When I create the group "<group>" and the child group "<child>"
    And I set the attribute tier of the group to "<tier>"
    And I add the user to the group
    Then the group should be listed by the search "<group>"
    And the group attribute tier should be "<tier>"
    And the group should have the member
    And the user should belong to the group
    And creating the group "<group>" again should fail with KeycloakResourceExistsError
    And the group should be counted and found by id and by path
    And the child group "<child>" should be listed under the group
    And the user should have 1 group counted
    When I assign the realm role "<role>" to the group
    And I assign the client role "<client_role>" to the group
    Then the token of the user should carry the realm role "<role>"
    And the group role views should list "<role>" and "<client_role>"
    And the management permissions of the group are readable or report the disabled feature
    When I unassign the client role "<client_role>" from the group
    When I unassign the realm role "<role>" from the group
    And I remove the user from the group
    Then the group should have no members
    When I delete the child group and the group
    Then reading the deleted group should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username  | password  | role         | group        | child       | tier | client_role  |
      | container    | groupuser | Pass-123a | bdd-group-r1 | bdd-group-g1 | bdd-child-1 | gold | bdd-group-c1 |
      | mock         | groupuser | Pass-123a | bdd-group-r1 | bdd-group-g1 | bdd-child-1 | gold | bdd-group-c2 |

  @users
  Scenario Outline: User counts, credentials, groups, federated identities, sessions and profile
    Given a configured <adapter_type> Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    Then the users are counted and filtered, and the user "<username>" has credentials, no consents and no unmanaged attributes
    When I add user "<username>" to a new group "<group>"
    Then the user "<username>" lists and counts the group "<group>"
    When I link user "<username>" to the identity provider "<idp_alias>" as "<external>"
    Then the user "<username>" lists the link to "<idp_alias>" and removes it
    And the user "<username>" with password "<password>" has a session, can be impersonated and the user profile is readable
    And the email actions for user "<username>" reach Keycloak and report the missing SMTP setup
    And deleting the user "00000000-0000-0000-0000-000000000000" should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username  | password  | group     | idp_alias | external |
      | container    | usrextra  | Pass-123a | extra-grp | usr-idp   | usrext   |
      | mock         | usrextra  | Pass-123a | extra-grp | usr-idp   | usrext   |

  @clients
  Scenario Outline: Clients by UUID with secrets and service accounts
    Given a configured <adapter_type> Keycloak adapter
    When I create the confidential client "<client>" with the secret "<secret>" and service accounts
    Then creating the client "<client>" again should fail with KeycloakResourceExistsError
    And the client "<client>" should be found by its uuid and by its client id
    And the client list filtered by "<client>" should contain it once
    And the secret of the client should be "<secret>"
    When I regenerate the secret of the client
    Then the secret of the client should differ from "<secret>"
    And the service account user of the client should be "service-account-<client>"
    When I update the description of the client to "<description>"
    Then the description of the client should be "<description>"
    When I delete the client
    Then reading the deleted client should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | client         | secret         | description |
      | container    | bdd-client-one | initial-secret | updated     |
      | mock         | bdd-client-one | initial-secret | updated     |

  @clients
  Scenario Outline: Clients by UUID with secrets, evaluation, sessions and nodes
    Given a configured <adapter_type> Keycloak adapter
    When I create the confidential client "<client>" with the secret "initial-secret" and service accounts
    And I list, read and update the client "<client>" by its UUID
    Then the client "<client>" is found by client id and carries the new description
    And the client "<client>" has a secret that can be regenerated and rotated
    And the client "<client>" evaluates example tokens, mappers, scope roles and installation config
    And the client "<client>" counts sessions, registers a node and reports management permissions
    When I delete the client "<client>" by its UUID
    Then the deleted client is no longer found

    Examples:
      | adapter_type | client       |
      | container    | extra-client |
      | mock         | extra-client |

  @realms
  Scenario: Keycloak rejects unknown fields in realm updates
    Given a configured container Keycloak adapter
    When I update the realm with the unknown field "notARealmField"
    Then the operation should fail with an error that is a KeycloakBadRequestError
