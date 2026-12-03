@needs-keycloak
Feature: Keycloak Auth Guards Caching, Headers and Envoy Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors the caching scenarios of ArchiPy keycloak_auth_guards_cache_envoy.feature. ArchiPy caches the remote UserInfo and permission lookups of its guards; ArchiNest caches the remote token introspection that verifyToken runs with the remote option, for REMOTE_CACHE_TTL_SECONDS. Active results only are cached, per token.
  Not applicable: the permission lookup caching scenarios (2) because ArchiNest has no UMA permissions, every Envoy scenario (the host routing, admin console, master realm and issuer scenarios, 5) and the Envoy variants of the cache scenarios because ArchiNest runs no Envoy container, the gRPC handler scenarios (3) and the FastAPI UserInfo scenarios (2) because there is no gRPC server and the Nest guard reads no UserInfo, and the Keycloak adapter HTTP span scenario, which belongs to the Elastic and OpenTelemetry APM features.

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
