Feature: Keycloak Adapter Tracing
  As a developer
  I want to see the calls the Keycloak adapter makes
  So that I can follow a request through to Keycloak

  Mirrors ArchiPy keycloak_adapter_apm.feature and the Keycloak HTTP span scenario of keycloak_auth_guards_cache_envoy.feature. The adapter opens no spans of its own: the HTTP instrumentation that the OpenTelemetry SDK registers records its requests, so each scenario runs a separate Node process that starts the SDK first and exports over OTLP to a receiver in this process. The attribute is url.full, the stable name of http.url.
  The Elastic APM Server routes come last and create a realm, as ArchiPy does. Not applicable: the sync and async twins (one asynchronous API).

  @tracing @needs-keycloak @needs-envoy
  Scenario Outline: Keycloak adapter requests emit HTTP spans
    Given adapter spans are exported over OTLP
    And the span probe targets the Keycloak container via <via>
    When an application process reads the realm through the Keycloak adapter
    Then an HTTP client span with attribute "url.full" containing "/admin/realms" should be exported

    Examples:
      | via    |
      | direct |
      | envoy  |

  @tracing
  Scenario: Keycloak adapter HTTP spans carry no client secret
    Given adapter spans are exported over OTLP
    And the span probe targets a stand-in Keycloak server
    When an application process reads the realm through the Keycloak adapter
    Then an HTTP client span with attribute "url.full" containing "/admin/realms" should be exported
    And no exported span should contain the admin client secret

  @tracing @needs-keycloak @needs-envoy @needs-apm-server @needs-apm-collector
  Scenario Outline: Keycloak adapter spans reach Elastic APM Server <route>
    Given adapter spans are exported to Elastic APM Server <route>
    And a configured container Keycloak adapter via <via>
    When I create a realm named "span-realm" with display name "Span Realm" using container adapter
    Then Elastic APM Server should store a span of type "external" with subtype "http"

    Examples:
      | route                 | via    |
      | directly              | direct |
      | through the collector | direct |
      | directly              | envoy  |
      | through the collector | envoy  |
