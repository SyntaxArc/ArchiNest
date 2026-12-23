@needs-keycloak @needs-envoy
Feature: Keycloak Clients, Keys and Tokens Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_clients_tokens.feature against a real Keycloak 26 container.
  The scenarios mirrored from ArchiPy use the adapter_type column and the configured realm instead of creating a realm and a client per example. The ArchiNest-only scenarios narrow token lifetimes, keys, brute force detection, the authorization code grant and required actions.
  The KeycloakMock differs from the server in that generated client certificates and keystores are placeholder bytes and the JWT authorization grant does not verify the signature of the assertion.
  Password reset and verify emails need an SMTP server, which the realm does not configure, so those scenarios assert the server side failure that Keycloak reports.

  @realms
  Scenario Outline: Realm administration with events, policies, localization, import and deletion
    Given a <adapter_type> Keycloak adapter pointed at a new realm "<realm_name>" via <via>
    Then the realm "<realm_name>" is listed and its event settings, client policies, profiles and types round-trip
    And the realm "<realm_name>" records and clears events and admin events
    And the realm "<realm_name>" manages default groups and localization texts
    And the realm "<realm_name>" exports, imports, logs everyone out and pushes revocation
    And the realm "<realm_name>" deletes a session, reports SMTP and permission settings and can be deleted

    Examples:
      | adapter_type | realm_name            | via    |
      | container    | realm-admin-container | direct |
      | container    | realm-admin-envoy     | envoy  |
      | mock         | realm-admin-mock      | direct |

  @realms
  Scenario Outline: Realm administration of token lifetimes
    Given a configured container Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I set the access token lifespan of the realm to <lifespan> seconds
    And I request a token with username "<username>" and password "<password>"
    Then the token should expire in at most <lifespan> seconds

    Examples:
      | username | password  | lifespan |
      | lifeuser | Pass-123a | 120      |

  @realms
  Scenario: Realm keys and brute force detection
    Given a configured container Keycloak adapter
    And I create a user with username "bruteuser" and password "Pass-123a"
    Then the realm should publish an active RS256 signing key
    When I fail to log in as "bruteuser" with the password "wrong-password"
    Then the brute force status of the user should report at least 1 failure
    When I clear the brute force status of the user
    Then the brute force status of the user should report 0 failures

  @tokens
  Scenario Outline: Token exchange
    Given a configured container Keycloak adapter
    And I have a valid token for "alice" with password "alice-pass"
    When I exchange the token for the audience "<audience>"
    Then the exchanged token should be issued for the audience "<audience>"
    And exchanging the token for the audience "no-such-client" should fail with KeycloakBadRequestError

    Examples:
      | audience                  |
      | archinest-exchange-target |

  @tokens
  Scenario: The authorization code grant rejects an unknown code
    Given a configured container Keycloak adapter
    Then exchanging the authorization code "not-a-code" for tokens should fail with KeycloakInvalidCredentialsError

  @tokens
  Scenario: Client credentials with a scope and the revoke endpoint
    Given a configured container Keycloak adapter
    When I request a client credentials token with the scope "openid"
    Then the client credentials response should list the scope "openid"
    And revoking the access token of the client succeeds

  @required-actions
  Scenario Outline: Required actions and authentication providers
    Given a configured container Keycloak adapter
    And I create a user with username "<username>" and password "<password>"
    When I set the required actions of the user to "UPDATE_PROFILE"
    And I add the required actions "VERIFY_EMAIL,UPDATE_PROFILE" to the user
    Then the user should have exactly the required actions "UPDATE_PROFILE,VERIFY_EMAIL"
    And the required action providers should include "UPDATE_PASSWORD"
    When I update the required action provider "CONFIGURE_TOTP" to enabled and not default
    Then sending a password reset email should fail with a server side error
    And sending a verify email should fail with a server side error
    When I clear the required actions of the user
    Then the user should have exactly the required actions ""

    Examples:
      | username   | password  |
      | actionuser | Pass-123a |

  @mock
  Scenario: Required actions and emails are recorded
    Given a configured mock Keycloak adapter
    And I create a user with username "actionuser" and password "Pass-123a"
    When I set the required actions of the user to "UPDATE_PROFILE"
    And I add the required actions "VERIFY_EMAIL,UPDATE_PROFILE" to the user
    Then the user should have exactly the required actions "UPDATE_PROFILE,VERIFY_EMAIL"
    And the required action providers should include "UPDATE_PASSWORD"
    When I send the password reset email and the verify email
    Then the mock should have recorded the email kinds "execute-actions,verify-email"

  @attackdetection
  Scenario Outline: Realm keys, attack detection, initial access tokens and client certificates
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I create a user with username "<username>" and password "<password>"
    Then the realm keys and the client registration policy providers are listed
    And the brute force status of user "<username>" is read and cleared
    And a client initial access token is created, listed and deleted
    And the client "<client_name>" generates and downloads a certificate

    Examples:
      | adapter_type | username        | password | client_name       | via    |
      | container    | misc-user-cont  | pass123  | misc-client-cont  | direct |
      | container    | misc-user-envoy | pass123  | misc-client-envoy | envoy  |
      | mock         | misc-user-mock  | pass123  | misc-client-mock  | direct |

  @identityproviders
  Scenario Outline: Identity providers with mappers
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I create the identity provider "<idp_alias>" with a mapper "<mapper>"
    Then the identity provider "<idp_alias>" and its mapper "<mapper>" are listed, read, updated and deleted

    Examples:
      | adapter_type | idp_alias | mapper       | via    |
      | container    | idp-cont  | mapper-cont  | direct |
      | container    | idp-envoy | mapper-envoy | envoy  |
      | mock         | idp-mock  | mapper-mock  | direct |

  @tokens
  Scenario Outline: Token exchange and the JWT authorization grant
    Given a configured <adapter_type> Keycloak adapter for the new client "<client_name>" via <via>
    And I create a user with username "<username>" and password "<password>"
    When I enable standard token exchange on the client "<client_name>"
    Then the access token of "<username>" with password "<password>" is exchanged for another access token and an ID token
    When I trust an external issuer for the client "<client_name>" and link user "<username>" as "<external>"
    Then a JWT signed by the external issuer is traded for an access token

    Examples:
      | adapter_type | username       | password | external      | client_name    | via    |
      | container    | exchuser-cont  | pass123  | exchext-cont  | exchange-cont  | direct |
      | container    | exchuser-envoy | pass123  | exchext-envoy | exchange-envoy | envoy  |
      | mock         | exchuser-mock  | pass123  | exchext-mock  | exchange-mock  | direct |

  @authz
  Scenario Outline: Requesting party tokens and AuthZEN decisions
    Given a configured <adapter_type> Keycloak adapter for the new client "<client_name>" via <via>
    And I enable authorization services for client "<client_name>"
    And I create a user with username "<username>" and password "<password>"
    When I protect the resource "<resource>" with scope "<scope>" for the realm role "offline_access" on client "<client_name>"
    Then the user "<username>" with password "<password>" gets a requesting party token for "<resource>#<scope>"
    And AuthZEN decides access to "<resource>" for "<username>" as granted for "<scope>" and denied for "write"

    Examples:
      | adapter_type | username      | password | resource      | scope | client_name      | via    |
      | container    | rptuser-cont  | pass123  | rpt-doc-cont  | read  | rpt-client-cont  | direct |
      | container    | rptuser-envoy | pass123  | rpt-doc-envoy | read  | rpt-client-envoy | envoy  |
      | mock         | rptuser-mock  | pass123  | rpt-doc-mock  | read  | rpt-client-mock  | direct |

  @roles
  Scenario Outline: Required actions, authentication providers and roles by name
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    Then the authenticator, form and client authenticator providers are listed
    And the required actions are listed, updated and reordered, and their settings are described
    When I manage the realm role "<role>" and the client role "<client_role>" of client "<client_name>" by name
    Then the roles "<role>" and "<client_role>" are listed with composites, users and groups

    Examples:
      | adapter_type | role             | client_role       | client_name        | via    |
      | container    | named-role-cont  | named-crole-cont  | named-client-cont  | direct |
      | container    | named-role-envoy | named-crole-envoy | named-client-envoy | envoy  |
      | mock         | named-role-mock  | named-crole-mock  | named-client-mock  | direct |
