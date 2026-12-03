@needs-keycloak
Feature: Keycloak Management Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_management.feature against a real Keycloak 26 container.
  Covered: groups with hierarchy, membership and roles, user counts, credentials and sessions, and clients by id with secrets.
  Not applicable, because ArchiNest has no such resource: authentication flows, client scopes, authorization services, UMA, federated identities, user profile, client evaluation and cluster nodes.
  ArchiPy rejects plain dictionaries for typed inputs; ArchiNest inputs are TypeScript interfaces, so that scenario has no runtime equivalent.
  Not applicable from ArchiPy keycloak_adapter_management.feature: authentication flows, client scope CRUD with mappers, authorization settings, authorization resources, scopes, policies and permissions, UMA resource sets and permission tickets, federated identities, user profile, client evaluation and cluster nodes, and the typed dictionary rejection outline.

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
    When I assign the realm role "<role>" to the group
    Then the token of the user should carry the realm role "<role>"
    When I unassign the realm role "<role>" from the group
    And I remove the user from the group
    Then the group should have no members
    When I delete the child group and the group
    Then reading the deleted group should fail with KeycloakResourceNotFoundError

    Examples:
      | adapter_type | username  | password  | role         | group        | child       | tier |
      | container    | groupuser | Pass-123a | bdd-group-r1 | bdd-group-g1 | bdd-child-1 | gold |
      | mock         | groupuser | Pass-123a | bdd-group-r1 | bdd-group-g1 | bdd-child-1 | gold |

  @users
  Scenario Outline: User counts, credentials, groups and sessions
    Given a configured container Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    Then the total user count should include the user
    And the user should have a password credential
    When I delete the password credential of the user
    Then the user should have no password credential
    And deleting the user "00000000-0000-0000-0000-000000000000" should fail with KeycloakResourceNotFoundError
    And the user should have no sessions

    Examples:
      | username  | password  |
      | countuser | Pass-123a |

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

  @realms
  Scenario: Keycloak rejects unknown fields in realm updates
    Given a configured container Keycloak adapter
    When I update the realm with the unknown field "notARealmField"
    Then the operation should fail with an error that is a KeycloakBadRequestError
