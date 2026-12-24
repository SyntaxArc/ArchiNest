import { KeycloakResourceNotFoundError } from '@archinest/core';
import { Logger } from '@nestjs/common';
import { adminGet, adminList } from '../../internal/admin-requests.js';
import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { RoleCompositesPort } from './role-composites.port.js';
import type { KeycloakRole } from './roles.types.js';

export class RoleCompositesAdapter extends RoleCompositesPort {
  private readonly logger = new Logger(RoleCompositesAdapter.name);

  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  listOfRealmRole(name: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, this.realmComposites(name));
  }

  listRealmRolesOfRealmRole(name: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${this.realmComposites(name)}/realm`);
  }

  async listClientRolesOfRealmRole(name: string, clientId: string): Promise<KeycloakRole[]> {
    const target = await resolveClientUuid(this.connection, clientId);
    return adminList(this.connection, `${this.realmComposites(name)}/clients/${segment(target)}`);
  }

  async addToRealmRole(name: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', this.realmComposites(name), { json: roles });
  }

  async addToRealmRoleByName(name: string, roleNames: string[]): Promise<void> {
    const roles = await this.found('/roles', roleNames);
    if (roles.length > 0) await this.addToRealmRole(name, roles);
  }

  async removeFromRealmRole(name: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', this.realmComposites(name), { json: roles });
  }

  async listOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, await this.clientComposites(clientId, name));
  }

  async listRealmRolesOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${await this.clientComposites(clientId, name)}/realm`);
  }

  async listClientRolesOfClientRole(clientId: string, name: string, targetClientId: string): Promise<KeycloakRole[]> {
    const target = await resolveClientUuid(this.connection, targetClientId);
    return adminList(this.connection, `${await this.clientComposites(clientId, name)}/clients/${segment(target)}`);
  }

  async addToClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('POST', await this.clientComposites(clientId, name), { json: roles });
  }

  async addToClientRoleByName(clientId: string, name: string, roleNames: string[]): Promise<void> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    const roles = await this.found(`/clients/${segment(uuid)}/roles`, roleNames);
    if (roles.length > 0) await this.addToClientRole(clientId, name, roles);
  }

  async removeFromClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', await this.clientComposites(clientId, name), { json: roles });
  }

  private async found(collection: string, roleNames: string[]): Promise<KeycloakRole[]> {
    const roles: KeycloakRole[] = [];
    for (const roleName of roleNames) {
      try {
        roles.push(await adminGet<KeycloakRole>(this.connection, `${collection}/${segment(roleName)}`));
      } catch (error) {
        if (!(error instanceof KeycloakResourceNotFoundError)) throw error;
        this.logger.warn(`Child role not found: ${roleName}`);
      }
    }
    return roles;
  }

  private realmComposites(name: string): string {
    return `/roles/${segment(name)}/composites`;
  }

  private async clientComposites(clientId: string, name: string): Promise<string> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return `/clients/${segment(uuid)}/roles/${segment(name)}/composites`;
  }
}
