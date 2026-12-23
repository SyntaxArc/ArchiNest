@needs-keycloak @needs-envoy
Feature: Keycloak Authentication Flows, Mappers and UMA Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_authn_mappers.feature.
  The examples use the configured realm instead of creating a realm per example.

  @authz
  Scenario Outline: Authorization queries, evaluation, protocol mapper bulk calls and group and component settings
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I enable authorization services for client "<client_name>"
    And I create a user with username "<username>" and password "<password>"
    When I protect the resource "<resource>" with scope "read" for the realm role "offline_access" on client "<client_name>"
    Then the resource "<resource>" and scope "read" of client "<client_name>" are found, filtered, searched and described
    And the policies and permissions of client "<client_name>" are found, searched, listed by provider and evaluated for user "<username>"
    And the client scope "<scope>" lists, bulk-adds and reads protocol mappers by id and protocol, and the group "<group>" and a component report their settings

    Examples:
      | adapter_type | client_name      | username      | password | resource     | scope          | group          | via    |
      | container    | azx-client-cont  | azxuser-cont  | pass123  | az-doc-cont  | az-scope-cont  | az-group-cont  | direct |
      | container    | azx-client-envoy | azxuser-envoy | pass123  | az-doc-envoy | az-scope-envoy | az-group-envoy | envoy  |
      | mock         | azx-client-mock  | azxuser-mock  | pass123  | az-doc-mock  | az-scope-mock  | az-group-mock  | direct |

  @clientscopes
  Scenario Outline: Typed protocol mapper configs change the tokens
    Given a configured <adapter_type> Keycloak adapter via <via>
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I create the confidential client "<audience_client>" with the secret "cov-secret" and service accounts
    When I add a typed hardcoded claim mapper "typed-claim-mapper" with claim "<claim>" and value "gold" to the client scope "<scope>" assigned to client "<client_name>"
    Then the typed mapper config is read back and the example token of client "<client_name>" carries claim "<claim>" as "gold"
    When I change the typed mapper to value "platinum"
    Then the typed mapper config is read back and the example token of client "<client_name>" carries claim "<claim>" as "platinum"
    When I add a typed audience mapper for client "<audience_client>" and a typed claim mapper "typed-client-claim" with claim "<client_claim>" and value "direct" to client "<client_name>"
    Then the typed client mappers are read back, updated and the example token of client "<client_name>" shows claim "<client_claim>" as "direct" and audience "<audience_client>"

    Examples:
      | adapter_type | scope             | claim | client_claim | client_name        | audience_client      | via    |
      | container    | typed-scope-cont  | tier  | origin       | typed-client-cont  | typed-audience-cont  | direct |
      | container    | typed-scope-envoy | tier  | origin       | typed-client-envoy | typed-audience-envoy | envoy  |
      | mock         | typed-scope-mock  | tier  | origin       | typed-client-mock  | typed-audience-mock  | direct |

  @tokens
  Scenario Outline: Chaining identity across two realms with token exchange and the JWT authorization grant
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I set up domain A "<realm_a>" with client "<client_a>", user "<username>" and domain B "<realm_b>" as an audience
    And I set up domain B "<realm_b>" with client "<client_b>" trusting domain A through the identity provider "<alias>"
    Then a token from domain A is exchanged for a JWT assertion and redeemed in domain B

    Examples:
      | adapter_type | realm_a       | realm_b       | client_a | client_b | username  | alias   | via    |
      | container    | chain-a-cont  | chain-b-cont  | clienta  | clientb  | chainuser | domaina | direct |
      | container    | chain-a-envoy | chain-b-envoy | clienta  | clientb  | chainuser | domaina | envoy  |

  @authz
  Scenario Outline: UMA permission checks with several permissions and creating an existing realm
    Given a configured <adapter_type> Keycloak adapter for the new client "<client_name>" via <via>
    And I enable authorization services for client "<client_name>"
    And I create a user with username "<username>" and password "<password>"
    When I protect the resource "<resource>" with scope "read" for the realm role "offline_access" on client "<client_name>"
    And I protect the resource "<resource2>" with scope "write" for the realm role "offline_access" on client "<client_name>"
    And I remember the user "<username>" with password "<password>" for the UMA checks
    Then UMA permissions_check answers true for "<resource>#read" and "<resource2>#write" together and false when "<resource>#write" is added
    And creating the realm "archinest" again with skip_exists reports it as existing and without skip_exists fails

    Examples:
      | adapter_type | username      | password | resource      | resource2      | client_name     | via    |
      | container    | umauser-cont  | pass123  | uma-doc-cont  | uma-doc2-cont  | uma-check-cont  | direct |
      | container    | umauser-envoy | pass123  | uma-doc-envoy | uma-doc2-envoy | uma-check-envoy | envoy  |
      | mock         | umauser-mock  | pass123  | uma-doc-mock  | uma-doc2-mock  | uma-check-mock  | direct |

  @components
  Scenario Outline: Component listing
    Given a configured <adapter_type> Keycloak adapter via <via>
    When I get all components
    Then the components request should succeed

    Examples:
      | adapter_type | via    |
      | container    | direct |
      | container    | envoy  |
      | mock         | direct |

  @impersonation
  Scenario: Token without act claim is not impersonated
    Given a decoded token without an act claim
    When the auth context is built
    Then the auth context is not impersonated

  @impersonation
  Scenario: Token with nested act claim exposes the actor chain
    Given a decoded token with act sub "admin-1" nested under act client "agent-app"
    When the auth context is built
    Then the auth context is impersonated by "admin-1"
    And the actor chain has 2 entries
    And the propagation headers carry the bearer token
