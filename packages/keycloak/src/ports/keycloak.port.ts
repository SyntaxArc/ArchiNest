import type { OidcPort } from '../protocols/oidc/oidc.port.js';
import type { IdentityProvidersPort } from '../resources/identity-providers/identity-providers.port.js';
import type { OrganizationGroupsPort } from '../resources/organizations/organization-groups.port.js';
import type { OrganizationsPort } from '../resources/organizations/organizations.port.js';
import type { RolesByIdPort } from '../resources/roles-by-id/roles-by-id.port.js';
import type { ClientScopesPort } from '../resources/client-scopes/client-scopes.port.js';
import type { ProtocolMappersPort } from '../resources/protocol-mappers/protocol-mappers.port.js';
import type { ScopeMappingsPort } from '../resources/scope-mappings/scope-mappings.port.js';
import type { AuthorizationPort } from '../resources/authorization/authorization.port.js';
import type { AuthzResourcesPort } from '../resources/authorization-objects/authz-resources.port.js';
import type { AuthzScopesPort } from '../resources/authorization-objects/authz-scopes.port.js';
import type { AuthzPoliciesPort } from '../resources/authorization-policies/authz-policies.port.js';
import type { AuthzPermissionsPort } from '../resources/authorization-policies/authz-permissions.port.js';
import type { ComponentsPort } from '../resources/components/components.port.js';
import type { UmaPort } from '../protocols/uma/uma.port.js';
import type { AuthzenPort } from '../protocols/authzen/authzen.port.js';
import type { AttackDetectionPort } from '../resources/attack-detection/attack-detection.port.js';
import type { ClientEvaluationPort } from '../resources/clients/client-evaluation.port.js';
import type { ClientsPort } from '../resources/clients/clients.port.js';
import type { GroupsPort } from '../resources/groups/groups.port.js';
import type { ClientPoliciesPort } from '../resources/realms/client-policies.port.js';
import type { RealmEventsPort } from '../resources/realms/realm-events.port.js';
import type { RealmsPort } from '../resources/realms/realms.port.js';
import type { RequiredActionsPort } from '../resources/required-actions/required-actions.port.js';
import type { RoleMappingsPort } from '../resources/role-mappings/role-mappings.port.js';
import type { RoleCompositesPort } from '../resources/roles/role-composites.port.js';
import type { RolesPort } from '../resources/roles/roles.port.js';
import type { SessionsPort } from '../resources/sessions/sessions.port.js';
import type { UsersPort } from '../resources/users/users.port.js';

export interface KeycloakHealth {
  status: 'up' | 'down';
  latencyMs: number;
  issuer?: string;
  error?: string;
}

export abstract class KeycloakPort {
  abstract readonly oidc: OidcPort;
  abstract readonly users: UsersPort;
  abstract readonly sessions: SessionsPort;
  abstract readonly roles: RolesPort;
  abstract readonly roleComposites: RoleCompositesPort;
  abstract readonly roleMappings: RoleMappingsPort;
  abstract readonly groups: GroupsPort;
  abstract readonly requiredActions: RequiredActionsPort;
  abstract readonly clients: ClientsPort;
  abstract readonly clientEvaluation: ClientEvaluationPort;
  abstract readonly realms: RealmsPort;
  abstract readonly realmEvents: RealmEventsPort;
  abstract readonly clientPolicies: ClientPoliciesPort;
  abstract readonly attackDetection: AttackDetectionPort;
  abstract readonly organizations: OrganizationsPort;
  abstract readonly organizationGroups: OrganizationGroupsPort;
  abstract readonly identityProviders: IdentityProvidersPort;
  abstract readonly rolesById: RolesByIdPort;
  abstract readonly clientScopes: ClientScopesPort;
  abstract readonly protocolMappers: ProtocolMappersPort;
  abstract readonly scopeMappings: ScopeMappingsPort;
  abstract readonly authorization: AuthorizationPort;
  abstract readonly authzResources: AuthzResourcesPort;
  abstract readonly authzScopes: AuthzScopesPort;
  abstract readonly authzPolicies: AuthzPoliciesPort;
  abstract readonly authzPermissions: AuthzPermissionsPort;
  abstract readonly components: ComponentsPort;
  abstract readonly uma: UmaPort;
  abstract readonly authzen: AuthzenPort;
  abstract check(): Promise<KeycloakHealth>;
}
