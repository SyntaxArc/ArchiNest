@needs-keycloak
Feature: Keycloak Auth Guards Caching, Headers and Envoy Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors the caching scenarios of ArchiPy keycloak_auth_guards_cache_envoy.feature. ArchiPy caches the remote UserInfo and permission lookups of its guards; ArchiNest caches the remote token introspection that verifyToken runs with the remote option, for REMOTE_CACHE_TTL_SECONDS. Active results only are cached, per token.
  The guard also caches its permission lookups, and the UserInfo lookup it makes for organization scopes, under a digest of the token.
  Not applicable: every Envoy scenario (the host routing, admin console, master realm and issuer scenarios, 5) and the Envoy variants of the cache scenarios because ArchiNest runs no Envoy container; the gRPC handler scenarios (3), which concern the gRPC guard of @archinest/grpc; the FastAPI UserInfo rejection scenarios (2) because the Nest guard verifies the access token locally; and the Keycloak adapter HTTP span scenario, which is in keycloak_adapter_apm.feature.

  @tokens
  Scenario: Auth remote introspection lookups are cached for the configured TTL
    Given a Keycloak adapter that caches remote lookups for 60 seconds
    And I create a user with username "cacheuser" and password "Pass-123a"
    And I have a valid token for "cacheuser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    And I verify the token remotely
    Then the remote verification should have succeeded

  @tokens
  Scenario: Auth remote introspection lookups are not cached unless a TTL is configured
    Given a configured container Keycloak adapter
    And I create a user with username "nocacheuser" and password "Pass-123a"
    And I have a valid token for "nocacheuser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    Then the remote validation of the token should fail with KeycloakInvalidTokenError

  @tokens
  Scenario: Auth cached lookups are looked up again after the TTL
    Given a Keycloak adapter that caches remote lookups for 1 seconds
    And I create a user with username "ttluser" and password "Pass-123a"
    And I have a valid token for "ttluser" with password "Pass-123a"
    When I verify the token remotely
    And I log out with the refresh token
    And the cached lookups have expired
    Then the remote validation of the token should fail with KeycloakInvalidTokenError

  @tokens
  Scenario: Auth cached lookups are kept apart per token
    Given a Keycloak adapter that caches remote lookups for 60 seconds
    And I create a user with username "cachefirst" and password "Pass-123a"
    And I have a valid token for "cachefirst" with password "Pass-123a"
    And I keep the token as the first token
    And I create a user with username "cachesecond" and password "Pass-123a"
    And I have a valid token for "cachesecond" with password "Pass-123a"
    When I verify the first token remotely
    And I log out with the refresh token
    Then the remote validation of the token should fail with KeycloakInvalidTokenError
    And the first token should still pass the remote verification

  @uma
  Scenario Outline: Auth permission lookups are cached for the configured TTL
    Given a configured <adapter_type> Keycloak adapter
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
      | adapter_type | client          | user          | role               |
      | container    | cache1-cont     | cache1-cont   | cache1-role-cont   |
      | mock         | cache1-mock     | cache1-mock   | cache1-role-mock   |

  @uma
  Scenario Outline: Auth permission lookups are not cached unless a TTL is configured
    Given a configured <adapter_type> Keycloak adapter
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
      | adapter_type | client          | user          | role               |
      | container    | cache2-cont     | cache2-cont   | cache2-role-cont   |
      | mock         | cache2-mock     | cache2-mock   | cache2-role-mock   |
