@needs-keycloak
Feature: Keycloak Authentication Flows, Mappers and UMA Testing
  As a developer
  I want to test Keycloak authentication operations
  So that I can ensure secure authentication and management operations

  Mirrors ArchiPy keycloak_adapter_authn_mappers.feature.
  The examples use the configured realm instead of creating a realm per example.

  @clientscopes
  Scenario Outline: Typed protocol mapper configs change the tokens
    Given a configured <adapter_type> Keycloak adapter
    And I create the confidential client "<client_name>" with the secret "cov-secret" and service accounts
    And I create the confidential client "<audience_client>" with the secret "cov-secret" and service accounts
    When I add a typed hardcoded claim mapper "typed-claim-mapper" with claim "<claim>" and value "gold" to the client scope "<scope>" assigned to client "<client_name>"
    Then the typed mapper config is read back and the example token of client "<client_name>" carries claim "<claim>" as "gold"
    When I change the typed mapper to value "platinum"
    Then the typed mapper config is read back and the example token of client "<client_name>" carries claim "<claim>" as "platinum"
    When I add a typed audience mapper for client "<audience_client>" and a typed claim mapper "typed-client-claim" with claim "<client_claim>" and value "direct" to client "<client_name>"
    Then the typed client mappers are read back, updated and the example token of client "<client_name>" shows claim "<client_claim>" as "direct" and audience "<audience_client>"

    Examples:
      | adapter_type | scope            | claim | client_claim | client_name       | audience_client     |
      | container    | typed-scope-cont | tier  | origin       | typed-client-cont | typed-audience-cont |
      | mock         | typed-scope-mock | tier  | origin       | typed-client-mock | typed-audience-mock |
