import { KeycloakPort } from '../ports/keycloak.port.js';
import type { KeycloakHealth } from '../ports/keycloak.port.js';
import { OidcMock } from '../protocols/oidc/oidc.mock.js';
import { RolesByIdMock } from '../resources/roles-by-id/roles-by-id.mock.js';
import { ClientScopesMock } from '../resources/client-scopes/client-scopes.mock.js';
import { ProtocolMappersMock } from '../resources/protocol-mappers/protocol-mappers.mock.js';
import { ScopeMappingsMock } from '../resources/scope-mappings/scope-mappings.mock.js';
import { AuthorizationMock } from '../resources/authorization/authorization.mock.js';
import { AuthzResourcesMock } from '../resources/authorization-objects/authz-resources.mock.js';
import { AuthzScopesMock } from '../resources/authorization-objects/authz-scopes.mock.js';
import { AuthzPoliciesMock } from '../resources/authorization-policies/authz-policies.mock.js';
import { AuthzPermissionsMock } from '../resources/authorization-policies/authz-permissions.mock.js';
import { ComponentsMock } from '../resources/components/components.mock.js';
import { UmaMock } from '../protocols/uma/uma.mock.js';
import { AuthzenMock } from '../protocols/authzen/authzen.mock.js';
import { AuthenticationFlowsMock } from '../resources/authentication-flows/authentication-flows.mock.js';
import { AuthenticatorsMock } from '../resources/authenticators/authenticators.mock.js';
import { ClientCertificatesMock } from '../resources/client-certificates/client-certificates.mock.js';
import { ClientInitialAccessMock } from '../resources/client-initial-access/client-initial-access.mock.js';
import { ClientRegistrationPolicyMock } from '../resources/client-registration-policy/client-registration-policy.mock.js';
import { AttackDetectionMock } from '../resources/attack-detection/attack-detection.mock.js';
import { ClientEvaluationMock } from '../resources/clients/client-evaluation.mock.js';
import { ClientsMock } from '../resources/clients/clients.mock.js';
import { GroupsMock } from '../resources/groups/groups.mock.js';
import { IdentityProvidersMock } from '../resources/identity-providers/identity-providers.mock.js';
import { OrganizationGroupsMock } from '../resources/organizations/organization-groups.mock.js';
import { OrganizationsMock } from '../resources/organizations/organizations.mock.js';
import { ClientPoliciesMock } from '../resources/realms/client-policies.mock.js';
import { RealmEventsMock } from '../resources/realms/realm-events.mock.js';
import { RealmsMock } from '../resources/realms/realms.mock.js';
import { RequiredActionsMock } from '../resources/required-actions/required-actions.mock.js';
import { RoleMappingsMock } from '../resources/role-mappings/role-mappings.mock.js';
import { RoleCompositesMock } from '../resources/roles/role-composites.mock.js';
import { RolesMock } from '../resources/roles/roles.mock.js';
import { SessionsMock } from '../resources/sessions/sessions.mock.js';
import { UsersMock } from '../resources/users/users.mock.js';
import { MockStore } from './mock-store.js';
import type { KeycloakMockOptions, SentEmail } from './mock-store.js';
import { MockTokens } from './mock-tokens.js';
import type { IssueTokenOptions } from './mock-tokens.js';

export class KeycloakMock extends KeycloakPort {
  readonly realm: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly sentEmails: SentEmail[];
  readonly oidc: OidcMock;
  readonly users: UsersMock;
  readonly sessions: SessionsMock;
  readonly roles: RolesMock;
  readonly roleComposites: RoleCompositesMock;
  readonly roleMappings: RoleMappingsMock;
  readonly groups: GroupsMock;
  readonly requiredActions: RequiredActionsMock;
  readonly clients: ClientsMock;
  readonly clientEvaluation: ClientEvaluationMock;
  readonly realms: RealmsMock;
  readonly realmEvents: RealmEventsMock;
  readonly clientPolicies: ClientPoliciesMock;
  readonly attackDetection: AttackDetectionMock;
  readonly clientRegistrationPolicy: ClientRegistrationPolicyMock;
  readonly clientInitialAccess: ClientInitialAccessMock;
  readonly clientCertificates: ClientCertificatesMock;
  readonly authenticators: AuthenticatorsMock;
  readonly authenticationFlows: AuthenticationFlowsMock;
  readonly authzen: AuthzenMock;
  readonly uma: UmaMock;
  readonly components: ComponentsMock;
  readonly authzPermissions: AuthzPermissionsMock;
  readonly authzPolicies: AuthzPoliciesMock;
  readonly authzScopes: AuthzScopesMock;
  readonly authzResources: AuthzResourcesMock;
  readonly authorization: AuthorizationMock;
  readonly scopeMappings: ScopeMappingsMock;
  readonly protocolMappers: ProtocolMappersMock;
  readonly clientScopes: ClientScopesMock;
  readonly rolesById: RolesByIdMock;
  readonly organizations: OrganizationsMock;
  readonly organizationGroups: OrganizationGroupsMock;
  readonly identityProviders: IdentityProvidersMock;
  private readonly store: MockStore;
  private readonly tokens: MockTokens;

  constructor(options: KeycloakMockOptions = {}) {
    super();
    this.store = new MockStore(options);
    this.tokens = new MockTokens(this.store);
    this.realm = this.store.realm;
    this.issuer = this.store.issuer;
    this.clientId = this.store.clientId;
    this.sentEmails = this.store.sentEmails;
    this.oidc = new OidcMock(this.store, this.tokens);
    this.users = new UsersMock(this.store);
    this.sessions = new SessionsMock(this.store);
    this.roles = new RolesMock(this.store, this.oidc);
    this.roleComposites = new RoleCompositesMock(this.store);
    this.roleMappings = new RoleMappingsMock(this.store);
    this.groups = new GroupsMock(this.store);
    this.requiredActions = new RequiredActionsMock(this.store);
    this.clients = new ClientsMock(this.store);
    this.clientEvaluation = new ClientEvaluationMock(this.store);
    this.realms = new RealmsMock(this.store);
    this.realmEvents = new RealmEventsMock(this.store);
    this.clientPolicies = new ClientPoliciesMock(this.store);
    this.attackDetection = new AttackDetectionMock(this.store);
    this.clientRegistrationPolicy = new ClientRegistrationPolicyMock();
    this.clientInitialAccess = new ClientInitialAccessMock(this.store);
    this.clientCertificates = new ClientCertificatesMock(this.store);
    this.authenticators = new AuthenticatorsMock(this.store);
    this.authenticationFlows = new AuthenticationFlowsMock(this.store);
    this.authzen = new AuthzenMock(this.store, this.tokens);
    this.uma = new UmaMock(this.store, this.tokens);
    this.components = new ComponentsMock(this.store);
    this.authzPermissions = new AuthzPermissionsMock(this.store);
    this.authzPolicies = new AuthzPoliciesMock(this.store);
    this.authzScopes = new AuthzScopesMock(this.store);
    this.authzResources = new AuthzResourcesMock(this.store);
    this.authorization = new AuthorizationMock(this.store);
    this.scopeMappings = new ScopeMappingsMock(this.store);
    this.protocolMappers = new ProtocolMappersMock(this.store);
    this.clientScopes = new ClientScopesMock(this.store);
    this.rolesById = new RolesByIdMock(this.store);
    this.organizations = new OrganizationsMock(this.store);
    this.organizationGroups = new OrganizationGroupsMock(this.store);
    this.identityProviders = new IdentityProvidersMock(this.store);
  }

  setHealthy(healthy: boolean): void {
    this.store.healthy = healthy;
  }

  reset(): void {
    this.store.reset();
  }

  issueToken(options: IssueTokenOptions = {}): Promise<string> {
    return this.tokens.issueToken(options);
  }

  clearAllCaches(): void {}

  async check(): Promise<KeycloakHealth> {
    return this.store.healthy
      ? { status: 'up', latencyMs: 0, issuer: this.issuer }
      : { status: 'down', latencyMs: 0, error: 'mock marked unhealthy' };
  }
}
