@needs-keycloak @needs-envoy
Feature: Keycloak Auth Guards Caching, Headers and Envoy Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors the caching scenarios of ArchiPy keycloak_auth_guards_cache_envoy.feature. ArchiPy caches the remote UserInfo and permission lookups of its guards; ArchiNest caches the remote token introspection that verifyToken runs with the remote option, for REMOTE_CACHE_TTL_SECONDS. Active results only are cached, per token.
  The guard also caches its permission lookups, and the UserInfo lookup it makes for organization scopes, under a digest of the token.
  The gateway scenarios run against the Envoy gateway with ArchiPy's routing: a public host that hides the master realm and the admin paths, and an admin host.
  Not applicable: the FastAPI UserInfo rejection scenarios (2) because the Nest guard reads UserInfo and is covered by the logged out session scenarios of keycloak_auth_guards.feature; and the Keycloak adapter HTTP span scenario, which is in keycloak_adapter_apm.feature.

  @tokens
  Scenario Outline: Auth remote introspection lookups are cached for the configured TTL
    Given a Keycloak adapter that caches remote lookups for 60 seconds via <via>
    And I create a user with username "cacheuser" and password "Pass-123a"
    And I have a valid token for "cacheuser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    And I verify the token remotely
    Then the remote verification should have succeeded

    Examples:
      | via    |
      | direct |
      | envoy  |

  @tokens
  Scenario Outline: Auth remote introspection lookups are not cached unless a TTL is configured
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "nocacheuser" and password "Pass-123a"
    And I have a valid token for "nocacheuser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    Then the remote validation of the token should fail with KeycloakInvalidTokenError

    Examples:
      | via    |
      | direct |
      | envoy  |

  @tokens
  Scenario Outline: Auth cached lookups are looked up again after the TTL
    Given a Keycloak adapter that caches remote lookups for 1 seconds via <via>
    And I create a user with username "ttluser" and password "Pass-123a"
    And I have a valid token for "ttluser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    And the cached lookups have expired
    Then the remote validation of the token should fail with KeycloakInvalidTokenError

    Examples:
      | via    |
      | direct |
      | envoy  |

  @tokens
  Scenario Outline: Auth cached lookups are kept apart per token
    Given a Keycloak adapter that caches remote lookups for 60 seconds via <via>
    And I create a user with username "cachefirst" and password "Pass-123a"
    And I have a valid token for "cachefirst" with password "Pass-123a"
    And I keep the token as the first token
    And I create a user with username "cachesecond" and password "Pass-123a"
    And I have a valid token for "cachesecond" with password "Pass-123a"
    When I verify the first token remotely
    And I log out with the refresh token
    Then the remote validation of the token should fail with KeycloakInvalidTokenError
    And the first token should still pass the remote verification

    Examples:
      | via    |
      | direct |
      | envoy  |

  @uma
  Scenario Outline: Auth permission lookups are cached for the configured TTL
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "auth-doc-cached" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak auth client "<client>" guards resource "auth-doc-cached" with scopes "read,write" and grants scope "write" to realm role "<role>"
    And the keycloak auth guard caches remote lookups for 60 seconds
    And the keycloak nest auth requires permissions "auth-doc-cached#read,auth-doc-cached#write"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    And the keycloak auth permission granting scope "read" on resource "auth-doc-cached" of client "<client>" is deleted
    And the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth guard returns the user info of user "<user>"

    Examples:
      | adapter_type | client       | user         | role              | via    |
      | container    | cache1-cont  | cache1-cont  | cache1-role-cont  | direct |
      | container    | cache1-envoy | cache1-envoy | cache1-role-envoy | envoy  |
      | mock         | cache1-mock  | cache1-mock  | cache1-role-mock  | direct |

  @uma
  Scenario Outline: Auth permission lookups are not cached unless a TTL is configured
    Given a configured <adapter_type> Keycloak adapter via <via>
    And a configured <adapter_type> Keycloak adapter for the new client "<client>"
    And I create a user with username "<user>" and password "pass123"
    And I create a realm role named "<role>" with description "Reader"
    And I assign the realm role "<role>" to the user
    And the keycloak auth access token of user "<user>" is obtained with password "pass123"
    And the keycloak auth client "<client>" guards resource "auth-doc-uncached" with scopes "read,write" and grants scope "read" to realm role "<role>"
    And the keycloak auth client "<client>" guards resource "auth-doc-uncached" with scopes "read,write" and grants scope "write" to realm role "<role>"
    And the keycloak nest auth requires permissions "auth-doc-uncached#read,auth-doc-uncached#write"
    When the keycloak auth nest guard is called with the access token of user "<user>"
    And the keycloak auth permission granting scope "read" on resource "auth-doc-uncached" of client "<client>" is deleted
    And the keycloak auth nest guard is called with the access token of user "<user>"
    Then the keycloak auth call fails with error code "KEYCLOAK_INSUFFICIENT_PERMISSIONS"

    Examples:
      | adapter_type | client       | user         | role              | via    |
      | container    | cache2-cont  | cache2-cont  | cache2-role-cont  | direct |
      | container    | cache2-envoy | cache2-envoy | cache2-role-envoy | envoy  |
      | mock         | cache2-mock  | cache2-mock  | cache2-role-mock  | direct |

  @auth-guards
  Scenario Outline: Auth gRPC handler reads the bearer scheme case-insensitively
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "authuser" and password "pass123"
    And I create the realm role "auth-reader" with description "Reader"
    And I assign the realm role "auth-reader" to the user
    And the keycloak auth access token of user "authuser" is obtained with password "pass123"
    And the keycloak grpc auth requires any of roles "auth-reader"
    When the keycloak auth grpc handler is invoked with the access token of user "authuser" under authorization scheme "BEARER"
    Then the keycloak auth grpc handler ran as user "authuser" with roles including "auth-reader"

    Examples:
      | via    |
      | direct |
      | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler rejects an empty bearer credential
    Given a configured container Keycloak adapter via <via>
    And the keycloak grpc auth requires any of roles "auth-reader"
    When the keycloak auth grpc handler is invoked with metadata key "authorization" value "Bearer "
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples:
      | via    |
      | direct |
      | envoy  |

  @auth-guards
  Scenario Outline: Auth gRPC handler rejects conflicting authorization headers
    Given a configured container Keycloak adapter via <via>
    And I create a user with username "authuser" and password "pass123"
    And I create the realm role "auth-reader" with description "Reader"
    And I assign the realm role "auth-reader" to the user
    And the keycloak auth access token of user "authuser" is obtained with password "pass123"
    And the keycloak grpc auth requires any of roles "auth-reader"
    When the keycloak auth grpc handler is invoked with a conflicting bearer token "other-token" next to the access token of user "authuser"
    Then the keycloak auth servicer context was aborted with status "UNAUTHENTICATED"
    And the keycloak auth grpc handler did not run

    Examples:
      | via    |
      | direct |
      | envoy  |

  @gateway
  Scenario Outline: Envoy routes <host> host requests for <path>
    Given the Keycloak realms "app" and "master2" exist
    When I request "<path>" on the "<host>" host
    Then the response status is <status>

    Examples:
      | host   | path                                              | status |
      | public | /realms/app/.well-known/openid-configuration      | 200    |
      | public | /realms/master2/.well-known/openid-configuration  | 200    |
      | public | /realms/master                                    | 404    |
      | public | /realms/master/                                   | 404    |
      | public | /realms/master/.well-known/openid-configuration   | 404    |
      | public | /realms/master/protocol/openid-connect/token      | 404    |
      | public | /admin/master/console/                            | 404    |
      | public | /admin/realms/app                                 | 404    |
      | admin  | /admin/master/console/                            | 200    |
      | admin  | /realms/master/.well-known/openid-configuration   | 200    |
      | admin  | /realms/app/.well-known/openid-configuration      | 404    |
      | admin  | /realms/master2/.well-known/openid-configuration  | 404    |
      | admin  | /                                                 | 404    |

  @gateway
  Scenario Outline: The admin console loads every URL from the <present> host
    When I request "/admin/master/console/" on the "admin" host
    Then the response body contains the <present> host
    And the response body does not contain the <absent> host

    Examples:
      | present | absent |
      | admin   | public |

  @gateway
  Scenario Outline: A resource linked from the admin console is served on the <host> host
    When I request "/admin/master/console/" on the "<host>" host
    And I request the first resource linked from the response on the "<host>" host
    Then the response status is 200

    Examples:
      | host  |
      | admin |

  @gateway
  Scenario Outline: The master realm token endpoint through the <host> host answers <status>
    When I request an admin token for the "master" realm on the "<host>" host
    Then the response status is <status>
    And the response access token is <token>

    Examples:
      | host   | status | token   |
      | admin  | 200    | present |
      | public | 404    | absent  |

  @gateway
  Scenario Outline: The <realm> realm issuer on the <host> host is the <expected> host
    Given the Keycloak realms "app" and "master2" exist
    Then the "<realm>" realm issuer on the "<host>" host is the <expected> host

    Examples:
      | realm  | host   | expected |
      | master | admin  | admin    |
      | app    | public | public   |
