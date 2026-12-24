@keycloak-dtos
Feature: Keycloak DTOs
  Mirrors ArchiPy keycloak_dtos.feature as far as ArchiNest has the same surface.
  ArchiNest has no Keycloak DTO classes: responses are typed interfaces with an index signature, so unknown fields are always kept and there is no request DTO to reject typos or to rename fields to wire names.
  The reduced surface that exists is checked here without Docker through KeycloakMock: response representations, verified token claims, AuthenticatedUser and the KeycloakConfigSection, whose unknown environment fields are rejected by the loader.
  The authenticated user claims outline maps raw token claims onto AuthenticatedUser and follows the scenarios mirrored from ArchiPy.
  ArchiPy request DTO and wire name scenarios are not ported because ArchiNest sends the input objects as they are.
  Not applicable from ArchiPy keycloak_dtos.feature: the request DTO scenarios (reject unknown fields, wire names, field and wire name validation, plain dictionaries, 4), the explicit attribute and dictionary serialization of response DTOs, the mutation result DTO scenarios (typed result, one result per kind of mutation and the id of a create result, 3), the sync and async connection option scenario (ArchiNest builds one fetch based connection).

  Scenario Outline: Response DTOs keep fields Keycloak adds later
    Given a Keycloak <dto> response with an unknown field "futureField"
    Then the <dto> response keeps "futureField" in its extra fields

    Examples:
      | dto                 |
      | KeycloakUser        |
      | KeycloakRole        |
      | KeycloakClient      |
      | KeycloakTokenClaims |

  Scenario: Configuration rejects fields that do not exist
    Given the Keycloak environment variables:
      | name                 | value |
      | KEYCLOAK__TYPO_FIELD | x     |
    When the Keycloak configuration is loaded from the environment
    Then the operation should fail with ConfigError
    And the Keycloak configuration issues include "KEYCLOAK__TYPO_FIELD does not match any config field"

  Scenario: A client key without a client certificate is rejected
    Given the Keycloak environment variables:
      | name                      | value        |
      | KEYCLOAK__TLS__CLIENT_KEY_FILE | /etc/key.pem |
    When the Keycloak configuration is loaded from the environment
    Then the operation should fail with ConfigError
    And the Keycloak configuration issues include "KEYCLOAK__TLS__CLIENT_KEY_FILE requires KEYCLOAK__TLS__CLIENT_CERT_FILE"

  Scenario Outline: Configuration serializes the <field> setting from the environment
    Given the Keycloak environment variables:
      | name              | value   |
      | KEYCLOAK__<field> | <value> |
    When the Keycloak configuration is loaded from the environment
    Then the Keycloak setting "<field>" is <expected>

    Examples: Settings
      | field                                | value                   | expected                  |
      | CLIENT_ID                            | portal                  | "portal"                  |
      | TLS__VERIFY_SSL                      | false                   | false                     |
      | TLS__VERIFY_SSL                      | False                   | false                     |
      | TLS__VERIFY_SSL                      | 0                       | false                     |
      | TLS__VERIFY_SSL                      | true                    | true                      |
      | TLS__VERIFY_SSL                      | 1                       | true                      |
      | TLS__VERIFY_SSL                      | /etc/ssl/private-ca.pem | "/etc/ssl/private-ca.pem" |
      | TIMEOUT                              | 4                       | 4                         |
      | TOKEN_VALIDATION__IS_REMOTE_ENABLED  | false                   | false                     |
      | JWKS_CACHE_TTL_SECONDS               | 60                      | 60                        |

  Scenario: Claims are mapped onto the attributes of the authenticated user
    Given token claims:
      """
      {
        "sub": "user-1",
        "preferred_username": "alice",
        "email": "alice@example.test",
        "email_verified": true,
        "name": "Alice Doe",
        "given_name": "Alice",
        "family_name": "Doe",
        "realm_access": {"roles": ["admin", "user"]},
        "resource_access": {"portal": {"roles": ["reports:read"]}},
        "scope": "openid profile",
        "sid": "session-1",
        "azp": "portal",
        "exp": 1900000000
      }
      """
    When the authenticated user is built from the claims
    Then the authenticated user attribute "sub" is "user-1"
    And the authenticated user attribute "actorId" is "user-1"
    And the authenticated user attribute "username" is "alice"
    And the authenticated user attribute "email" is "alice@example.test"
    And the authenticated user attribute "emailVerified" is true
    And the authenticated user attribute "name" is "Alice Doe"
    And the authenticated user attribute "givenName" is "Alice"
    And the authenticated user attribute "familyName" is "Doe"
    And the authenticated user attribute "realmRoles" is ["admin","user"]
    And the authenticated user attribute "clientRoles" is {"portal":["reports:read"]}
    And the authenticated user attribute "scopes" is ["openid","profile"]
    And the authenticated user attribute "sessionId" is "session-1"
    And the authenticated user attribute "authorizedParty" is "portal"
    And the authenticated user attribute "expiresAt" is 1900000000

  Scenario: Missing claims leave the optional attributes undefined
    Given token claims:
      """
      {"sub": "user-2"}
      """
    When the authenticated user is built from the claims
    Then the authenticated user attribute "username" is undefined
    And the authenticated user attribute "emailVerified" is false
    And the authenticated user attribute "realmRoles" is []
    And the authenticated user attribute "clientRoles" is {}
    And the authenticated user attribute "scopes" is []

  Scenario: Claims without a subject are refused
    Given token claims:
      """
      {"preferred_username": "ghost"}
      """
    When the authenticated user is built from the claims
    Then the operation should fail with TypeError

  Scenario Outline: The authenticated user answers <check> with <expected>
    Given token claims:
      """
      {
        "sub": "user-3",
        "realm_access": {"roles": ["admin"]},
        "resource_access": {"portal": {"roles": ["reports:read", "reports:write"]}},
        "scope": "openid profile"
      }
      """
    When the authenticated user is built from the claims
    Then the authenticated user check "<check>" is <expected>

    Examples: Role and scope checks
      | check                                 | expected |
      | hasRealmRole admin                    | true     |
      | hasRealmRole root                     | false    |
      | hasClientRole portal reports:read     | true     |
      | hasClientRole portal missing          | false    |
      | hasClientRole other reports:read      | false    |
      | hasRole admin                         | true     |
      | hasRole reports:read                  | false    |
      | hasRole reports:read portal           | true     |
      | hasAnyRole root,admin                 | true     |
      | hasAnyRole root,missing               | false    |
      | hasAllRoles admin,reports:read portal | true     |
      | hasAllRoles admin,root                | false    |
      | hasScope openid                       | true     |
      | hasScope email                        | false    |
      | hasAllScopes openid,profile           | true     |
      | hasAllScopes openid,email             | false    |

  Scenario: Missing resources raise typed Keycloak errors
    Given a Keycloak mock
    When the user "no-such-user" is read from the mock
    Then the operation should fail with KeycloakResourceNotFoundError
    And the error status should be 404

  Scenario: Duplicate resources raise typed Keycloak errors
    Given a Keycloak mock
    And a Keycloak user "dup" exists in the mock
    When the Keycloak user "dup" is created again in the mock
    Then the operation should fail with UserAlreadyExistsError
    And the error status should be 409

  Scenario: Secrets are left out when the Keycloak configuration is printed
    Given the Keycloak environment variables:
      | name                           | value      |
      | KEYCLOAK__CLIENT_SECRET_KEY    | top-secret |
      | KEYCLOAK__ADMIN__PASSWORD      | admin-pass |
    When the Keycloak configuration is loaded from the environment
    Then printing the Keycloak configuration shows neither "top-secret" nor "admin-pass"

  Scenario: Admin calls are refused until they are switched on
    Given a Keycloak adapter with admin calls switched off
    When the realm is read through that adapter
    Then the operation should fail with ConfigurationError

  @claims
  Scenario Outline: Authenticated user claims
    Given the token claims:
      """
      <claims>
      """
    When the claims are mapped to an authenticated user
    Then the authenticated user outcome should be "<outcome>"

    Examples:
      | claims                                                                                               | outcome                       |
      | {"sub":"u1","preferred_username":"alice","scope":"openid  email","realm_access":{"roles":["admin"]}} | user:alice:admin:openid,email |
      | {"sub":"u2","realm_access":"nope","resource_access":{"a":"nope","b":{"roles":[1,"ok"]}}}             | user:-::                      |
      | {"preferred_username":"x"}                                                                           | TypeError                     |
      | {"sub":""}                                                                                           | TypeError                     |

  Scenario: A new client gets ArchiPy's defaults
    Given a Keycloak mock
    When the client "billing" is created in the mock
    Then the client "billing" is confidential with a service account
