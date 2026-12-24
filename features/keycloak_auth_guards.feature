@needs-keycloak @needs-envoy
Feature: Keycloak Auth Guards Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_auth_guards.feature. ArchiPy has FastAPI dependencies and gRPC interceptors; ArchiNest has the Nest KeycloakAuthGuard, RolesGuard, the Public, Roles, AllRoles, Scopes and CurrentUser decorators and a pluggable token extractor.
  The guards registered for KeycloakMock reject expired, malformed and subject-less tokens and enforce roles, scopes and client roles without Docker, and run after the scenarios mirrored from ArchiPy.
  Real tokens issued by the Keycloak container drive in-process Nest applications served over HTTP, and the DomainExceptionFilter turns the domain errors into the response bodies asserted here.
  Organizations come from UserInfo, which the guard reads only when the token scope asks for organizations; resource ownership, permissions and the organization requirement are the ResourceOwner, RequirePermissions and RequireOrganization decorators, and CurrentOwner and CurrentActor replace get_authenticated_owner and get_authenticated_actor.
  The gRPC handler scenarios and the grpc transport rows run the GrpcKeycloakAuth guard of @archinest/grpc.
  Not applicable here: "Owner claim details must match the ownership identity" (an Owner is only built by resolveOwner, so inconsistent claim details cannot be supplied).
  Differences: a malformed subject or organization identifier is rejected when the owner is resolved rather than when the context is built, and guard failures use the KEYCLOAK_ error codes.
  ArchiPy keycloak_auth_guards_grpc.feature is mirrored by the feature of that name for @archinest/grpc. The caching scenarios of keycloak_auth_guards_cache_envoy.feature are in the feature of the same name.

  @guards
  Scenario Outline: Auth NestJS guard sets the auth context for a valid token
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/me" with the access token
    Then the response status should be 200
    And the response field "username" should be "alice"
    When I call GET "/demo/actor" with the access token
    Then the response status should be 200
    And the response field "actorId" should equal the subject of the token

    Examples:
      | via    |
      | direct |
      | envoy  |

  @guards
  Scenario Outline: Auth NestJS guard accepts a client role from resource access
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/client-role" with the access token
    Then the response status should be 200

    Examples:
      | via    |
      | direct |
      | envoy  |

  @guards
  Scenario Outline: Auth NestJS guard rejects missing credentials
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    When I call GET "/demo/me" without a token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_MISSING_TOKEN"
    When I call GET "/demo/me" with the authorization header "Basic abc"
    Then the response status should be 401

    Examples:
      | via    |
      | direct |
      | envoy  |

  @guards
  Scenario Outline: Auth NestJS guard rejects a garbage token
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    When I call GET "/demo/me" with the token "garbage"
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @guards
  Scenario Outline: Auth NestJS guard rejects an expired token
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    And I create a user with username "expireduser" and password "Pass-123a"
    And the realm access token lifespan is 1 second
    And I have a valid token for "expireduser" with password "Pass-123a"
    When I wait 3 seconds
    And I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_TOKEN_EXPIRED"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @guards
  Scenario Outline: Auth NestJS guard rejects a caller without the required role
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/any-role" with the access token
    Then the response status should be 403
    And the response field "code" should be "KEYCLOAK_INSUFFICIENT_PERMISSIONS"
    And the missing any of roles should be "admin,auditor"

    Examples:
      | via    |
      | direct |
      | envoy  |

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
  Scenario Outline: Auth NestJS guard requires every role when all roles are required
    Given a configured container Keycloak adapter via <via>
    And a Nest application protected by the Keycloak guards
    And I have a valid token for "alice" with password "alice-pass"
    When I call GET "/demo/all-roles" with the access token
    Then the response status should be 403
    And the missing all of roles should be "admin"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @uma
  Scenario Outline: Auth NestJS guard allows a granted UMA permission
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "auth-doc" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak nest auth requires permissions "auth-doc#read"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth guard returns the user info of user "<user>"

    Examples:
      | adapter_type | client       | user        | role             | via    |
      | container    | perm-1-cont  | perm1-cont  | perm1-role-cont  | direct |
      | container    | perm-1-envoy | perm1-envoy | perm1-role-envoy | envoy  |
      | mock         | perm-1-mock  | perm1-mock  | perm1-role-mock  | direct |

  @uma
  Scenario Outline: Auth NestJS guard denies an ungranted UMA permission
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "auth-doc" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak nest auth requires permissions "auth-doc#read,auth-doc#write"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth call fails with error code "KEYCLOAK_INSUFFICIENT_PERMISSIONS"
    And the keycloak auth error lists missing permission "auth-doc#write"

    Examples:
      | adapter_type | client       | user        | role             | via    |
      | container    | perm-2-cont  | perm2-cont  | perm2-role-cont  | direct |
      | container    | perm-2-envoy | perm2-envoy | perm2-role-envoy | envoy  |
      | mock         | perm-2-mock  | perm2-mock  | perm2-role-mock  | direct |

  @uma
  Scenario Outline: Auth NestJS guard denies a request when every UMA permission is ungranted
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "auth-doc" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak nest auth requires permissions "auth-doc#write"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth call fails with error code "KEYCLOAK_INSUFFICIENT_PERMISSIONS"
    And the keycloak auth error lists missing permission "auth-doc#write"

    Examples:
      | adapter_type | client       | user        | role             | via    |
      | container    | perm-3-cont  | perm3-cont  | perm3-role-cont  | direct |
      | container    | perm-3-envoy | perm3-envoy | perm3-role-envoy | envoy  |
      | mock         | perm-3-mock  | perm3-mock  | perm3-role-mock  | direct |

  @ownership
  Scenario Outline: Auth NestJS guard allows the owner of a resource
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And I create a user with username "<other>" and password "pass123"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<other>" is obtained with password "pass123"
    And the keycloak nest auth guards resource type "users" by path parameter "user_uuid"
    And the keycloak auth request path parameter "user_uuid" is the id of user "<user>"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth guard returns the user info of user "<user>"

    Examples:
      | adapter_type | client      | user       | other            | role            | via    |
      | container    | own-1-cont  | own1-cont  | own1-other-cont  | own1-role-cont  | direct |
      | container    | own-1-envoy | own1-envoy | own1-other-envoy | own1-role-envoy | envoy  |
      | mock         | own-1-mock  | own1-mock  | own1-other-mock  | own1-role-mock  | direct |

  @ownership
  Scenario Outline: Auth NestJS guard denies a non owner of a resource
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And I create a user with username "<other>" and password "pass123"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<other>" is obtained with password "pass123"
    And the keycloak nest auth guards resource type "users" by path parameter "user_uuid"
    And the keycloak auth request path parameter "user_uuid" is the id of user "<other>"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth call fails with error code "KEYCLOAK_INSUFFICIENT_PERMISSIONS"

    Examples:
      | adapter_type | client      | user       | other            | role            | via    |
      | container    | own-2-cont  | own2-cont  | own2-other-cont  | own2-role-cont  | direct |
      | container    | own-2-envoy | own2-envoy | own2-other-envoy | own2-role-envoy | envoy  |
      | mock         | own-2-mock  | own2-mock  | own2-other-mock  | own2-role-mock  | direct |

  @ownership
  Scenario Outline: Auth NestJS guard lets an admin role bypass resource ownership
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And I create a user with username "<other>" and password "pass123"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<other>" is obtained with password "pass123"
    And the keycloak nest auth guards resource type "users" by path parameter "user_uuid"
    And the keycloak nest auth treats roles "<role>" as admin roles
    And the keycloak auth request path parameter "user_uuid" is the id of user "<other>"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth guard returns the user info of user "<user>"

    Examples:
      | adapter_type | client      | user       | other            | role            | via    |
      | container    | own-3-cont  | own3-cont  | own3-other-cont  | own3-role-cont  | direct |
      | container    | own-3-envoy | own3-envoy | own3-other-envoy | own3-role-envoy | envoy  |
      | mock         | own-3-mock  | own3-mock  | own3-other-mock  | own3-role-mock  | direct |

  @ownership
  Scenario Outline: Auth NestJS guard rejects a request missing the resource path parameter
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak nest auth guards resource type "users" by path parameter "user_uuid"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth call fails with error code "INVALID_ARGUMENT"

    Examples:
      | adapter_type | client      | user       | other            | role            | via    |
      | container    | own-4-cont  | own4-cont  | own4-other-cont  | own4-role-cont  | direct |
      | container    | own-4-envoy | own4-envoy | own4-other-envoy | own4-role-envoy | envoy  |
      | mock         | own-4-mock  | own4-mock  | own4-other-mock  | own4-role-mock  | direct |

  @ownership
  Scenario Outline: Auth NestJS guard refuses a resource guard with only one of its two arguments
    Given a configured mock Keycloak adapter
    And the keycloak nest auth sets only its <argument> to "<value>"
    When the keycloak auth nest guard is called without credentials
    Then the keycloak auth call fails with error code "CONFIGURATION_ERROR"

    Examples:
      | argument       | value     |
      | resource type  | users     |
      | path parameter | user_uuid |

  @auth-guards
  Scenario Outline: Auth gRPC handler runs with the auth context for a valid token
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "authuser" and password "pass123"
    And I create the realm role "auth-reader" with description "Reader"
    And I assign the realm role "auth-reader" to the user
    And the keycloak auth access token of user "authuser" is obtained with password "pass123"
    And the keycloak grpc auth requires any of roles "auth-reader"
    When the keycloak auth grpc handler is invoked with the bearer access token of user "authuser"
    Then the keycloak auth grpc handler ran as user "authuser" with roles including "auth-reader"
    And the keycloak auth grpc handler returned "handled"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler accepts a raw token without the bearer prefix
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "authuser" and password "pass123"
    And I create the realm role "auth-reader" with description "Reader"
    And I assign the realm role "auth-reader" to the user
    And the keycloak auth access token of user "authuser" is obtained with password "pass123"
    When the keycloak auth grpc handler is invoked with the raw access token of user "authuser"
    Then the keycloak auth grpc handler ran as user "authuser" with roles including "auth-reader"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @organization-guards
  Scenario Outline: Auth guards read UserInfo organizations while access tokens stay minimal
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I enable organization of the realm
    And I create a user with username "<user>" and password "pass123"
    And user "<user>" belongs to <count> organizations with organization IDs enabled in UserInfo
    And the default organization requirement is <configured>
    And the organization requirement of the guard is "<override>"
    When user "<user>" obtains a token with organization scope "<scope>"
    And the organization <transport> guard is called for user "<user>"
    Then the organization guard outcome is "<outcome>"

    Examples:
      | adapter_type | user           | count | scope    | configured | override | outcome  | via    | transport |
      | container    | org0-cont      | 0     | personal | false      | default  | accepted | direct | nest      |
      | container    | org1-cont      | 1     | selected | false      | true     | accepted | direct | nest      |
      | container    | org1-envoy     | 1     | selected | false      | true     | accepted | envoy  | nest      |
      | container    | org2-cont      | 2     | all      | false      | default  | accepted | direct | nest      |
      | container    | org3-cont      | 1     | all      | false      | true     | denied   | direct | nest      |
      | container    | org4-cont      | 0     | personal | true       | default  | denied   | direct | nest      |
      | container    | org5-cont      | 0     | personal | true       | false    | accepted | direct | nest      |
      | container    | org6-cont      | 0     | personal | false      | true     | denied   | direct | nest      |
      | container    | org7-cont      | 1     | aliases  | false      | default  | accepted | direct | nest      |
      | container    | org8-cont      | 2     | multiple | false      | default  | denied   | direct | nest      |
      | mock         | org0-mock      | 0     | personal | false      | default  | accepted | direct | nest      |
      | mock         | org1-mock      | 1     | selected | false      | true     | accepted | direct | nest      |
      | mock         | org2-mock      | 2     | all      | false      | default  | accepted | direct | nest      |
      | mock         | org3-mock      | 1     | all      | false      | true     | denied   | direct | nest      |
      | mock         | org4-mock      | 0     | personal | true       | default  | denied   | direct | nest      |
      | mock         | org5-mock      | 0     | personal | true       | false    | accepted | direct | nest      |
      | mock         | org6-mock      | 0     | personal | false      | true     | denied   | direct | nest      |
      | mock         | org7-mock      | 1     | aliases  | false      | default  | accepted | direct | nest      |
      | mock         | org8-mock      | 2     | multiple | false      | default  | denied   | direct | nest      |
      | container    | org0-grpc-cont | 0     | personal | false      | default  | accepted | direct | grpc      |
      | container    | org1-grpc-cont | 1     | selected | false      | true     | accepted | direct | grpc      |
      | container    | org2-grpc-cont | 2     | all      | false      | default  | accepted | direct | grpc      |
      | container    | org3-grpc-cont | 1     | all      | false      | true     | denied   | direct | grpc      |
      | container    | org4-grpc-cont | 0     | personal | true       | default  | denied   | direct | grpc      |
      | container    | org5-grpc-cont | 0     | personal | true       | false    | accepted | direct | grpc      |
      | container    | org6-grpc-cont | 0     | personal | false      | true     | denied   | direct | grpc      |
      | container    | org7-grpc-cont | 1     | aliases  | false      | default  | accepted | direct | grpc      |
      | container    | org8-grpc-cont | 2     | multiple | false      | default  | denied   | direct | grpc      |
      | mock         | org0-grpc-mock | 0     | personal | false      | default  | accepted | direct | grpc      |
      | mock         | org1-grpc-mock | 1     | selected | false      | true     | accepted | direct | grpc      |
      | mock         | org2-grpc-mock | 2     | all      | false      | default  | accepted | direct | grpc      |
      | mock         | org3-grpc-mock | 1     | all      | false      | true     | denied   | direct | grpc      |
      | mock         | org4-grpc-mock | 0     | personal | true       | default  | denied   | direct | grpc      |
      | mock         | org5-grpc-mock | 0     | personal | true       | false    | accepted | direct | grpc      |
      | mock         | org6-grpc-mock | 0     | personal | false      | true     | denied   | direct | grpc      |
      | mock         | org7-grpc-mock | 1     | aliases  | false      | default  | accepted | direct | grpc      |
      | mock         | org8-grpc-mock | 2     | multiple | false      | default  | denied   | direct | grpc      |

  @organization-attributes
  Scenario Outline: Auth guards preserve organization attributes returned by UserInfo
    Given a configured <adapter_type> Keycloak adapter
    And I enable organization of the realm
    And I create a user with username "<user>" and password "pass123"
    And user "<user>" belongs to <count> organizations with organization IDs enabled in UserInfo
    And the organizations have these attributes
      | attribute   | values                     |
      | plan        | ["enterprise"]             |
      | country     | ["DE"]                     |
      | website     | ["https://acme.example"]   |
      | departments | ["engineering", "support"] |
      | locale      | ["de-DE"]                  |
      | custom_code | ["customer-42"]            |
    When user "<user>" obtains a token with organization scope "<scope>"
    And the organization <transport> guard is called for user "<user>"
    Then organization DTOs expose the configured attributes and preserve them when serialized

    Examples:
      | adapter_type | user            | count | scope    | transport |
      | container    | attr1-cont      | 1     | selected | nest      |
      | container    | attr2-cont      | 2     | all      | nest      |
      | mock         | attr1-mock      | 1     | selected | nest      |
      | mock         | attr2-mock      | 2     | all      | nest      |
      | container    | attr1-grpc-cont | 1     | selected | grpc      |
      | container    | attr2-grpc-cont | 2     | all      | grpc      |
      | mock         | attr1-grpc-mock | 1     | selected | grpc      |
      | mock         | attr2-grpc-mock | 2     | all      | grpc      |

  @ownership-integration
  Scenario Outline: NestJS resolves resource ownership from real Keycloak authentication
    Given a configured <adapter_type> Keycloak adapter
    And I enable organization of the realm
    And I create a user with username "<user>" and password "pass123"
    And user "<user>" belongs to <count> organizations with organization IDs enabled in UserInfo
    And the default organization requirement is false
    When user "<user>" obtains a token with organization scope "<scope>"
    And the nest endpoint resolves ownership using "<resolver>" for user "<user>"
    Then the authenticated ownership outcome is "<outcome>" for user "<user>"

    Examples:
      | adapter_type | user         | count | scope            | resolver | outcome      |
      | container    | own0-cont    | 0     | personal         | explicit | USER         |
      | container    | own1-cont    | 2     | personal         | request  | USER         |
      | container    | own2-cont    | 1     | selected         | explicit | ORGANIZATION |
      | container    | own3-cont    | 2     | selected         | request  | ORGANIZATION |
      | container    | own4-cont    | 1     | all              | request  | denied       |
      | container    | own5-cont    | 2     | all              | explicit | denied       |
      | container    | own6-cont    | 1     | aliases-selected | explicit | denied       |
      | container    | own7-cont    | 1     | aliases-selected | request  | denied       |
      | mock         | own0-mock    | 0     | personal         | explicit | USER         |
      | mock         | own1-mock    | 2     | personal         | request  | USER         |
      | mock         | own2-mock    | 1     | selected         | explicit | ORGANIZATION |
      | mock         | own3-mock    | 2     | selected         | request  | ORGANIZATION |
      | mock         | own4-mock    | 1     | all              | request  | denied       |
      | mock         | own5-mock    | 2     | all              | explicit | denied       |

  @malformed-user-uuid
  Scenario: NestJS rejects a malformed subject as unauthenticated
    Given a configured mock Keycloak adapter
    And a mock access token with the subject "not-a-uuid"
    When the protected identity endpoint is called with the subject "not-a-uuid"
    Then the protected identity endpoint rejects the caller as unauthenticated

  @unit @keycloak-ownership
  Scenario: Resolve personal ownership
    Given an ownership context with scope "openid" and organizations "none" and selection "none"
    When I resolve the authenticated owner explicitly
    Then the resolved owner is "USER" with UUID "11111111-1111-4111-8111-111111111111"
    And the resolved owner is immutable

  @unit @keycloak-ownership
  Scenario Outline: Actor and owner helpers identify both parties consistently
    Given an ownership context with scope "openid" and organizations "none" and selection "none"
    And the acting chain is "<chain>"
    When I resolve the authenticated actor
    Then the actor is "<type>" with identifier "<identifier>"
    When I resolve the authenticated actor and owner together
    Then the actor is "<type>" with identifier "<identifier>"
    And the resolved owner is "USER" with UUID "11111111-1111-4111-8111-111111111111"

    Examples:
      | chain  | type   | identifier                           |
      | direct | USER   | 11111111-1111-4111-8111-111111111111 |
      | user   | USER   | 44444444-4444-4444-8444-444444444444 |
      | client | CLIENT | service-client                       |
      | nested | CLIENT | service-client                       |

  @unit @keycloak-ownership
  Scenario: The actor helper rejects unauthenticated access
    Given no keycloak auth context is set
    When I resolve the authenticated actor
    Then ownership resolution fails with "UNAUTHENTICATED"

  @unit @keycloak-ownership
  Scenario: Combined actor and owner helper rejects unauthenticated access
    Given no keycloak auth context is set
    When I resolve the authenticated actor and owner together
    Then ownership resolution fails with "UNAUTHENTICATED"

  @unit @keycloak-ownership
  Scenario: Combined helper does not return a partial result for ambiguous ownership
    Given an ownership context with scope "openid organization:*" and organizations "selected" and selection "none"
    When I resolve the authenticated actor and owner together
    Then ownership resolution fails with "PERMISSION_DENIED"

  @unit @keycloak-ownership
  Scenario: Resolve a selected organization
    Given an ownership context with scope "openid organization:acme" and organizations "selected" and selection "selected"
    When I resolve the authenticated owner explicitly
    Then the resolved owner is "ORGANIZATION" with UUID "22222222-2222-4222-8222-222222222222"

  @unit @keycloak-ownership
  Scenario Outline: Reject ambiguous and inconsistent organization ownership
    Given an ownership context with scope "<scope>" and organizations "<organizations>" and selection "<selection>"
    When I resolve the authenticated owner explicitly
    Then ownership resolution fails with "PERMISSION_DENIED"

    Examples:
      | scope                    | organizations | selection  |
      | openid organization:*    | none          | none       |
      | openid organization:*    | selected      | none       |
      | openid organization:*    | selected      | selected   |
      | openid organization:*    | multiple      | none       |
      | openid organization      | none          | none       |
      | openid organization:acme | none          | none       |
      | openid                   | aliases       | none       |
      | openid                   | selected      | none       |
      | openid                   | multiple      | none       |
      | openid                   | none          | selected   |
      | openid                   | selected      | other      |
      | openid                   | selected      | missing-id |
      | openid                   | multiple      | selected   |
      | openid                   | mixed         | selected   |

  @unit @keycloak-ownership
  Scenario: Never fall back to personal ownership when only raw claims contain an organization
    Given an ownership context with scope "openid" and organizations "none" and selection "none"
    And only raw UserInfo contains an organization claim
    When I resolve the authenticated owner explicitly
    Then ownership resolution fails with "PERMISSION_DENIED"

  @unit @keycloak-ownership
  Scenario: Personal ownership belongs to the subject during impersonation
    Given an ownership context with scope "openid" and organizations "none" and selection "none"
    And the ownership context has an impersonating actor
    When I resolve the owner through the request context
    Then the resolved owner is "USER" with UUID "11111111-1111-4111-8111-111111111111"

  @unit @keycloak-ownership
  Scenario: The request helper resolves organization ownership
    Given an ownership context with scope "openid organization:acme" and organizations "selected" and selection "selected"
    When I resolve the owner through the request context
    Then the resolved owner is "ORGANIZATION" with UUID "22222222-2222-4222-8222-222222222222"

  @unit @keycloak-ownership
  Scenario: The request helper rejects wildcard ownership
    Given an ownership context with scope "openid organization:*" and organizations "selected" and selection "none"
    When I resolve the owner through the request context
    Then ownership resolution fails with "PERMISSION_DENIED"

  @unit @keycloak-ownership
  Scenario: The request helper rejects unauthenticated access
    Given no keycloak auth context is set
    When I resolve the owner through the request context
    Then ownership resolution fails with "UNAUTHENTICATED"

  @unit @keycloak-ownership
  Scenario Outline: Malformed UUIDs cannot enter the authenticated context
    When I construct an ownership context with malformed "<field>"
    Then the ownership context fails UUID validation

    Examples:
      | field                      |
      | user UUID                  |
      | organization UUID          |
      | selected organization UUID |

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
  Scenario: Auth NestJS guard with remote token validation rejects a logged out session
    Given a configured container Keycloak adapter
    And a Nest application protected by the Keycloak guards
    And I create a user with username "remoteguard" and password "Pass-123a"
    And I have a valid token for "remoteguard" with password "Pass-123a"
    When I call GET "/demo/me" with the access token
    Then the response status should be 200
    When I log out with the refresh token
    And I call GET "/demo/me" with the access token
    Then the response status should be 401

  @guards
  Scenario: Auth NestJS guard without remote token validation keeps a logged out token until it expires
    Given a configured container Keycloak adapter
    And a Nest application without remote token validation
    And I create a user with username "localguard" and password "Pass-123a"
    And I have a valid token for "localguard" with password "Pass-123a"
    When I log out with the refresh token
    And I call GET "/demo/me" with the access token
    Then the response status should be 200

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

  @guards
  Scenario: Auth NestJS guards registered for the mock refuse a subject that is not a UUID
    Given a configured mock Keycloak adapter
    And a Nest application protected by the Keycloak mock guards
    And a mock access token with the defect "text-subject"
    When I call GET "/demo/me" with the access token
    Then the response status should be 401
    And the response field "code" should be "KEYCLOAK_INVALID_TOKEN"

  @guards
  Scenario: Auth code behind a guard reads the caller without a parameter
    Given a configured mock Keycloak adapter
    And a Nest application protected by the Keycloak mock guards
    And a mock access token with the realm roles "auditor", the client roles "reports:read" and the scopes "openid"
    When I call GET "/demo/context" with the access token
    Then the response status should be 200
    And the response field "id" should equal the subject of the token
