@needs-keycloak @needs-envoy
Feature: Keycloak Management Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_management.feature against a real Keycloak 26 container.
  The examples use the configured realm instead of creating a realm and a client per example.
  ArchiPy rejects plain dictionaries for typed inputs and unknown fields in realm updates before sending them; ArchiNest inputs are TypeScript interfaces checked at compile time, so those two scenarios have no runtime equivalent.

  @groups
  Scenario Outline: Group CRUD hierarchy membership and roles
    Given a configured <adapter_type> Keycloak adapter via <via>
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
      | adapter_type | username        | password  | role               | group              | child             | tier | client_role        | via    |
      | container    | groupuser       | Pass-123a | bdd-group-r1       | bdd-group-g1       | bdd-child-1       | gold | bdd-group-c1       | direct |
      | container    | groupuser-envoy | Pass-123a | bdd-group-r1-envoy | bdd-group-g1-envoy | bdd-child-1-envoy | gold | bdd-group-c1-envoy | envoy  |
      | mock         | groupuser       | Pass-123a | bdd-group-r1       | bdd-group-g1       | bdd-child-1       | gold | bdd-group-c2       | direct |

  @users
  Scenario Outline: User counts, credentials, groups, federated identities, sessions and profile
    Given a configured <adapter_type> Keycloak adapter via <via>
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
      | adapter_type | username       | password  | group           | idp_alias     | external     | via    |
      | container    | usrextra       | Pass-123a | extra-grp       | usr-idp       | usrext       | direct |
      | container    | usrextra-envoy | Pass-123a | extra-grp-envoy | usr-idp-envoy | usrext-envoy | envoy  |
      | mock         | usrextra       | Pass-123a | extra-grp       | usr-idp       | usrext       | direct |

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
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I create the confidential client "<client>" with the secret "initial-secret" and service accounts
    And I list, read and update the client "<client>" by its UUID
    Then the client "<client>" is found by client id and carries the new description
    And the client "<client>" has a secret that can be regenerated and rotated
    And the client "<client>" evaluates example tokens, mappers, scope roles and installation config
    And the client "<client>" counts sessions, registers a node and reports management permissions
    When I delete the client "<client>" by its UUID
    Then the deleted client is no longer found

    Examples:
      | adapter_type | client             | via    |
      | container    | extra-client       | direct |
      | container    | extra-client-envoy | envoy  |
      | mock         | extra-client       | direct |

  @realms
  Scenario Outline: Keycloak rejects unknown fields in realm updates
    Given a configured container Keycloak adapter via <via>
    When I update the realm with the unknown field "notARealmField"
    Then the operation should fail with an error that is a KeycloakBadRequestError

    Examples:
      | via    |
      | direct |
      | envoy  |

  @clientscopes
  Scenario Outline: Client scope CRUD mappers and assignments
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    When I create a coverage client scope
    Then client scope creation should succeed
    When I list all client scopes
    Then the client scopes list should succeed
    When I get the coverage client scope by id
    Then getting the coverage client scope by id should succeed
    When I get the coverage client scope by name
    Then getting the coverage client scope by name should succeed
    When I update the coverage client scope description
    Then updating the coverage client scope should succeed
    When I add a mapper to the coverage client scope for client "<client_name>"
    Then adding a mapper to the coverage client scope should succeed
    And the coverage scope mapper creation result has the id of the new resource
    When I list mappers on the coverage client scope
    Then listing client scope mappers should succeed
    When I update the coverage client scope mapper
    Then updating the coverage client scope mapper should succeed
    When I delete the coverage client scope mapper
    Then deleting the coverage client scope mapper should succeed
    When I add a mapper to client "<client_name>"
    Then adding a client mapper should succeed
    And the coverage client mapper creation result has the id of the new resource
    When I list mappers on client "<client_name>"
    Then listing client mappers should succeed
    When I update the coverage client mapper
    Then updating the coverage client mapper should succeed
    When I remove the coverage client mapper
    Then removing the coverage client mapper should succeed
    When I list default client scopes for client "<client_name>"
    Then listing default client scopes should succeed
    When I add the coverage scope as default for client "<client_name>"
    Then adding default client scope should succeed
    When I remove the coverage scope from default scopes for client "<client_name>"
    Then removing default client scope should succeed
    When I list optional client scopes for client "<client_name>"
    Then listing optional client scopes should succeed
    When I add the coverage scope as optional for client "<client_name>"
    Then adding optional client scope should succeed
    When I remove the coverage scope from optional scopes for client "<client_name>"
    Then removing optional client scope should succeed
    When I list realm default client scopes
    Then listing realm default client scopes should succeed
    When I add the coverage scope to realm default scopes
    Then adding realm default client scope should succeed
    When I remove the coverage scope from realm default scopes
    Then removing realm default client scope should succeed
    When I list realm optional client scopes
    Then listing realm optional client scopes should succeed
    When I add the coverage scope to realm optional scopes
    Then adding realm optional client scope should succeed
    When I remove the coverage scope from realm optional scopes
    Then removing realm optional client scope should succeed
    When I delete the coverage client scope
    Then deleting the coverage client scope should succeed

    Examples:
      | adapter_type | client_name      | via    |
      | container    | cov-client-cont  | direct |
      | container    | cov-client-envoy | envoy  |
      | mock         | cov-client-mock  | direct |

  @authz
  Scenario Outline: Authorization settings retrieval
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I enable authorization services for client "<client_name>"
    When I get authorization settings for client "<client_name>"
    Then the authorization settings request should succeed

    Examples:
      | adapter_type | client_name     | via    |
      | container    | authz-set-cont  | direct |
      | container    | authz-set-envoy | envoy  |
      | mock         | authz-set-mock  | direct |

  @authz
  Scenario Outline: Authorization resources scopes policies and permissions
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I enable authorization services for client "<client_name>"
    When I create the authorization scope "read" for client "<client_name>"
    And I create the authorization resource "report" with scope "read" for client "<client_name>"
    And I create the role policy "readers" for realm role "offline_access" on client "<client_name>"
    And I create the client policy "self" for client "<client_name>"
    And I create the scope permission "read-report" on resource "report" scope "read" policy "readers" for client "<client_name>"
    Then the authorization objects of client "<client_name>" are listed as scope "read", resource "report", policies "readers,self" and permission "read-report"
    When I set the description of scope permission "read-report" to "updated" for client "<client_name>"
    Then the scope permission "read-report" of client "<client_name>" has description "updated" and its policies and scopes are readable
    When I delete the authorization policy "self" and resource "report" of client "<client_name>"
    Then the policy "self" and resource "report" of client "<client_name>" no longer exist

    Examples:
      | adapter_type | client_name     | via    |
      | container    | authz-obj-cont  | direct |
      | container    | authz-obj-envoy | envoy  |
      | mock         | authz-obj-mock  | direct |

  @uma
  Scenario Outline: UMA resource sets policies and permission tickets
    Given a configured <adapter_type> Keycloak adapter for the new client "<client_name>" via <via>
    And I enable authorization services for client "<client_name>"
    When I create the UMA resource set "docs" with scope "view"
    Then the UMA resource set "docs" is typed, owned by the client and listed
    When I create the UMA policy "viewers" for realm role "offline_access" on resource set "docs"
    And I set the description of UMA policy "viewers" on resource set "docs" to "updated"
    Then querying UMA policies of resource set "docs" returns "viewers" with description "updated"
    And a UMA permission ticket for resource "docs" scope "view" is issued
    When I delete the UMA policy "viewers" and resource set "docs"
    Then the UMA resource set "docs" no longer exists

    Examples:
      | adapter_type | client_name    | via    |
      | container    | uma-mgmt-cont  | direct |
      | container    | uma-mgmt-envoy | envoy  |
      | mock         | uma-mgmt-mock  | direct |

  @authentication
  Scenario Outline: Create and manage authentication flows
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I create a coverage authentication flow
    Then the authentication flow creation should succeed
    And the coverage flow creation result has the id of the new resource
    When I list all authentication flows
    Then the authentication flows list should include the coverage flow
    When I get the coverage authentication flow by id
    Then the authentication flow get by id should succeed
    When I update the coverage authentication flow description
    Then the authentication flow update should succeed
    When I copy the coverage authentication flow
    Then the authentication flow copy should succeed
    And the coverage copy creation result has the id of the new resource
    When I add a subflow to the coverage authentication flow
    Then the authentication subflow creation should succeed
    And the coverage subflow creation result has the id of the new resource
    When I add a username-password execution to the coverage flow
    Then the authentication execution creation should succeed
    And the coverage execution creation result has the id of the new resource
    When I list executions for the coverage authentication flow
    Then the authentication executions list should succeed
    When I get the coverage flow execution details
    Then the authentication execution get should succeed
    When I update the coverage flow execution
    Then the authentication execution update should succeed
    When I change the coverage flow execution priority
    Then the execution priority change should succeed
    When I list authenticator providers
    Then the authenticator providers list should succeed
    When I get the username-password authenticator config description
    Then the authenticator config description get should succeed
    When I create execution config for the coverage flow execution
    Then the execution config step should succeed or be skipped
    And the coverage config creation result has the id of the new resource
    When I delete the coverage flow execution
    Then the authentication execution deletion should succeed
    When I delete the copied coverage authentication flow
    Then the copied authentication flow deletion should succeed
    When I delete the coverage authentication flow
    Then the authentication flow deletion should succeed

    Examples:
      | adapter_type | via    |
      | container    | direct |
      | container    | envoy  |
      | mock         | direct |
