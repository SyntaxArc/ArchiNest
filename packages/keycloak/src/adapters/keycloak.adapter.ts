import { BaseConfig, BaseError } from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import type { OnModuleDestroy } from '@nestjs/common';
import { KeycloakConnection } from '../internal/keycloak.connection.js';
import { KeycloakPort } from '../ports/keycloak.port.js';
import type { KeycloakHealth } from '../ports/keycloak.port.js';
import { OidcAdapter } from '../protocols/oidc/oidc.adapter.js';
import { RolesByIdAdapter } from '../resources/roles-by-id/roles-by-id.adapter.js';
import { ClientScopesAdapter } from '../resources/client-scopes/client-scopes.adapter.js';
import { ProtocolMappersAdapter } from '../resources/protocol-mappers/protocol-mappers.adapter.js';
import { ScopeMappingsAdapter } from '../resources/scope-mappings/scope-mappings.adapter.js';
import { AuthorizationAdapter } from '../resources/authorization/authorization.adapter.js';
import { AuthzResourcesAdapter } from '../resources/authorization-objects/authz-resources.adapter.js';
import { AuthzScopesAdapter } from '../resources/authorization-objects/authz-scopes.adapter.js';
import { AuthzPoliciesAdapter } from '../resources/authorization-policies/authz-policies.adapter.js';
import { AuthzPermissionsAdapter } from '../resources/authorization-policies/authz-permissions.adapter.js';
import { ComponentsAdapter } from '../resources/components/components.adapter.js';
import { UmaAdapter } from '../protocols/uma/uma.adapter.js';
import { AuthzenAdapter } from '../protocols/authzen/authzen.adapter.js';
import { AuthenticationFlowsAdapter } from '../resources/authentication-flows/authentication-flows.adapter.js';
import { AuthenticatorsAdapter } from '../resources/authenticators/authenticators.adapter.js';
import { ClientCertificatesAdapter } from '../resources/client-certificates/client-certificates.adapter.js';
import { ClientInitialAccessAdapter } from '../resources/client-initial-access/client-initial-access.adapter.js';
import { ClientRegistrationPolicyAdapter } from '../resources/client-registration-policy/client-registration-policy.adapter.js';
import { AttackDetectionAdapter } from '../resources/attack-detection/attack-detection.adapter.js';
import { ClientEvaluationAdapter } from '../resources/clients/client-evaluation.adapter.js';
import { ClientsAdapter } from '../resources/clients/clients.adapter.js';
import { GroupsAdapter } from '../resources/groups/groups.adapter.js';
import { IdentityProvidersAdapter } from '../resources/identity-providers/identity-providers.adapter.js';
import { OrganizationGroupsAdapter } from '../resources/organizations/organization-groups.adapter.js';
import { OrganizationsAdapter } from '../resources/organizations/organizations.adapter.js';
import { ClientPoliciesAdapter } from '../resources/realms/client-policies.adapter.js';
import { RealmEventsAdapter } from '../resources/realms/realm-events.adapter.js';
import { RealmsAdapter } from '../resources/realms/realms.adapter.js';
import { RequiredActionsAdapter } from '../resources/required-actions/required-actions.adapter.js';
import { RoleMappingsAdapter } from '../resources/role-mappings/role-mappings.adapter.js';
import { RoleCompositesAdapter } from '../resources/roles/role-composites.adapter.js';
import { RolesAdapter } from '../resources/roles/roles.adapter.js';
import { SessionsAdapter } from '../resources/sessions/sessions.adapter.js';
import { UsersAdapter } from '../resources/users/users.adapter.js';

export class KeycloakAdapter extends KeycloakPort implements OnModuleDestroy {
  readonly oidc: OidcAdapter;
  readonly users: UsersAdapter;
  readonly sessions: SessionsAdapter;
  readonly roles: RolesAdapter;
  readonly roleComposites: RoleCompositesAdapter;
  readonly roleMappings: RoleMappingsAdapter;
  readonly groups: GroupsAdapter;
  readonly requiredActions: RequiredActionsAdapter;
  readonly clients: ClientsAdapter;
  readonly clientEvaluation: ClientEvaluationAdapter;
  readonly realms: RealmsAdapter;
  readonly realmEvents: RealmEventsAdapter;
  readonly clientPolicies: ClientPoliciesAdapter;
  readonly attackDetection: AttackDetectionAdapter;
  readonly clientRegistrationPolicy: ClientRegistrationPolicyAdapter;
  readonly clientInitialAccess: ClientInitialAccessAdapter;
  readonly clientCertificates: ClientCertificatesAdapter;
  readonly authenticators: AuthenticatorsAdapter;
  readonly authenticationFlows: AuthenticationFlowsAdapter;
  readonly authzen: AuthzenAdapter;
  readonly uma: UmaAdapter;
  readonly components: ComponentsAdapter;
  readonly authzPermissions: AuthzPermissionsAdapter;
  readonly authzPolicies: AuthzPoliciesAdapter;
  readonly authzScopes: AuthzScopesAdapter;
  readonly authzResources: AuthzResourcesAdapter;
  readonly authorization: AuthorizationAdapter;
  readonly scopeMappings: ScopeMappingsAdapter;
  readonly protocolMappers: ProtocolMappersAdapter;
  readonly clientScopes: ClientScopesAdapter;
  readonly rolesById: RolesByIdAdapter;
  readonly organizations: OrganizationsAdapter;
  readonly organizationGroups: OrganizationGroupsAdapter;
  readonly identityProviders: IdentityProvidersAdapter;
  private readonly connection: KeycloakConnection;

  constructor(config: KeycloakConfigSection = BaseConfig.globalConfig().KEYCLOAK) {
    super();
    this.connection = new KeycloakConnection(config);
    this.oidc = new OidcAdapter(this.connection, config);
    this.users = new UsersAdapter(this.connection);
    this.sessions = new SessionsAdapter(this.connection);
    this.roles = new RolesAdapter(this.connection, this.oidc, config);
    this.roleComposites = new RoleCompositesAdapter(this.connection);
    this.roleMappings = new RoleMappingsAdapter(this.connection, this.roles);
    this.groups = new GroupsAdapter(this.connection);
    this.requiredActions = new RequiredActionsAdapter(this.connection, this.users);
    this.clients = new ClientsAdapter(this.connection);
    this.clientEvaluation = new ClientEvaluationAdapter(this.connection);
    this.realms = new RealmsAdapter(this.connection);
    this.realmEvents = new RealmEventsAdapter(this.connection);
    this.clientPolicies = new ClientPoliciesAdapter(this.connection);
    this.attackDetection = new AttackDetectionAdapter(this.connection);
    this.clientRegistrationPolicy = new ClientRegistrationPolicyAdapter(this.connection);
    this.clientInitialAccess = new ClientInitialAccessAdapter(this.connection);
    this.clientCertificates = new ClientCertificatesAdapter(this.connection);
    this.authenticators = new AuthenticatorsAdapter(this.connection);
    this.authenticationFlows = new AuthenticationFlowsAdapter(this.connection);
    this.authzen = new AuthzenAdapter(this.connection);
    this.uma = new UmaAdapter(this.connection, config);
    this.components = new ComponentsAdapter(this.connection);
    this.authzPermissions = new AuthzPermissionsAdapter(this.connection);
    this.authzPolicies = new AuthzPoliciesAdapter(this.connection);
    this.authzScopes = new AuthzScopesAdapter(this.connection);
    this.authzResources = new AuthzResourcesAdapter(this.connection);
    this.authorization = new AuthorizationAdapter(this.connection);
    this.scopeMappings = new ScopeMappingsAdapter(this.connection);
    this.protocolMappers = new ProtocolMappersAdapter(this.connection);
    this.clientScopes = new ClientScopesAdapter(this.connection);
    this.rolesById = new RolesByIdAdapter(this.connection);
    this.organizations = new OrganizationsAdapter(this.connection);
    this.organizationGroups = new OrganizationGroupsAdapter(this.connection);
    this.identityProviders = new IdentityProvidersAdapter(this.connection);
  }

  onModuleDestroy(): void {
    this.connection.close();
  }

  clearAllCaches(): void {
    this.connection.clearCaches();
    this.oidc.clearCaches();
  }

  async check(): Promise<KeycloakHealth> {
    const started = Date.now();
    try {
      const configuration = await this.oidc.getWellKnownConfiguration();
      const issuer = typeof configuration['issuer'] === 'string' ? configuration['issuer'] : undefined;
      return { status: 'up', latencyMs: Date.now() - started, ...(issuer === undefined ? {} : { issuer }) };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - started,
        error:
          error instanceof BaseError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : String(error),
      };
    }
  }
}
