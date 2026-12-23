import { KeycloakInsufficientPermissionsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { KeycloakConfigSection } from '@archinest/core';
import type { KeycloakConnection, KeycloakRequest } from '../../internal/keycloak.connection.js';
import { asArray, segment } from '../../internal/payload.js';
import { grantedPermissions } from '../oidc/uma-ticket-grant.js';
import { permissionText } from './uma-permissions.js';
import { UmaPort } from './uma.port.js';
import type {
  UmaPermission,
  UmaPolicy,
  UmaPolicyFilter,
  UmaResource,
  UmaResourceFilter,
  UmaResourceInput,
  UmaTicket,
} from './uma.types.js';

type ProtectionRequest = Pick<KeycloakRequest, 'query' | 'json' | 'creating'>;

export class UmaAdapter extends UmaPort {
  private token: { value: string; expiresAt: number } | undefined;

  constructor(
    private readonly connection: KeycloakConnection,
    private readonly config: KeycloakConfigSection,
  ) {
    super();
  }

  async createResource(input: UmaResourceInput): Promise<UmaResource> {
    return (await this.protection('POST', '/resource_set', { json: input, creating: true })) as UmaResource;
  }

  async getResource(resourceId: string): Promise<UmaResource> {
    return (await this.protection('GET', `/resource_set/${segment(resourceId)}`)) as UmaResource;
  }

  async updateResource(resourceId: string, input: UmaResourceInput): Promise<void> {
    await this.protection('PUT', `/resource_set/${segment(resourceId)}`, { json: input });
  }

  async deleteResource(resourceId: string): Promise<void> {
    await this.protection('DELETE', `/resource_set/${segment(resourceId)}`);
  }

  async listResources(): Promise<UmaResource[]> {
    const ids = await this.listResourceIds();
    return Promise.all(ids.map((id) => this.getResource(id)));
  }

  async listResourceIds(filter: UmaResourceFilter = {}): Promise<string[]> {
    const { exactName, max, first, ...rest } = filter;
    const query = { ...rest, exactName: exactName ?? false, first: first ?? 0, max: max ?? -1 };
    return asArray<string>(await this.protection('GET', '/resource_set', { query }));
  }

  async createPolicy(resourceId: string, policy: UmaPolicy): Promise<UmaPolicy> {
    const path = `/uma-policy/${segment(resourceId)}`;
    return (await this.protection('POST', path, { json: policy, creating: true })) as UmaPolicy;
  }

  async updatePolicy(policyId: string, policy: UmaPolicy): Promise<void> {
    await this.protection('PUT', `/uma-policy/${segment(policyId)}`, { json: policy });
  }

  async deletePolicy(policyId: string): Promise<void> {
    await this.protection('DELETE', `/uma-policy/${segment(policyId)}`);
  }

  async queryPolicies(filter: UmaPolicyFilter = {}): Promise<UmaPolicy[]> {
    const query = { ...filter, first: filter.first ?? 0, max: filter.max ?? -1 };
    return asArray<UmaPolicy>(await this.protection('GET', '/uma-policy', { query }));
  }

  async createPermissionTicket(permissions: readonly UmaPermission[]): Promise<UmaTicket> {
    const json = await Promise.all(permissions.map((permission) => this.ticketEntry(permission)));
    return (await this.protection('POST', '/permission', { json })) as UmaTicket;
  }

  async permissionsCheck(
    accessToken: string,
    permissions: readonly UmaPermission[],
    extra: Record<string, string> = {},
  ): Promise<boolean> {
    if (permissions.length === 0) return true;
    const asked = permissions.map(permissionText);
    try {
      const granted = await grantedPermissions(this.connection, accessToken, this.config.CLIENT_ID, asked, extra);
      return permissions.every((wanted) =>
        granted.some(
          (entry) =>
            (entry.rsname === wanted.resource || entry.rsid === wanted.resource) &&
            (wanted.scope === undefined || entry.scopes?.includes(wanted.scope) === true),
        ),
      );
    } catch (error) {
      if (error instanceof KeycloakInsufficientPermissionsError) return false;
      throw error;
    }
  }

  private async ticketEntry({ resource, scope }: UmaPermission): Promise<Record<string, unknown>> {
    const entry: Record<string, unknown> = scope === undefined ? {} : { resource_scopes: [scope] };
    if (resource === undefined) return entry;
    const [id] = await this.listResourceIds({ name: resource, exactName: true, max: 1 });
    if (id === undefined) throw new KeycloakResourceNotFoundError({ resource });
    return { ...entry, resource_id: id };
  }

  private async protection(method: KeycloakRequest['method'], path: string, extra: ProtectionRequest = {}): Promise<unknown> {
    const bearer = await this.protectionToken();
    const full = `${this.connection.realmPath}/authz/protection${path}`;
    const response = await this.connection.request({ method, path: full, kind: 'other', bearer, ...extra });
    return response.data;
  }

  private async protectionToken(): Promise<string> {
    if (this.token !== undefined && this.token.expiresAt > Date.now()) return this.token.value;
    const tokens = await this.connection.tokenRequest({ grant_type: 'client_credentials' });
    this.token = { value: tokens.accessToken, expiresAt: Date.now() + Math.max((tokens.expiresIn - 10) * 1000, 0) };
    return this.token.value;
  }
}
