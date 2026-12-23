import { adminList } from '../../internal/admin-requests.js';
import { resolveClientUuid } from '../../internal/client-directory.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { RoleCompositesPort } from './role-composites.port.js';
import type { KeycloakRole } from './roles.types.js';

export class RoleCompositesAdapter extends RoleCompositesPort {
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

  async removeFromClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void> {
    await this.connection.admin('DELETE', await this.clientComposites(clientId, name), { json: roles });
  }

  private realmComposites(name: string): string {
    return `/roles/${segment(name)}/composites`;
  }

  private async clientComposites(clientId: string, name: string): Promise<string> {
    const uuid = await resolveClientUuid(this.connection, clientId);
    return `/clients/${segment(uuid)}/roles/${segment(name)}/composites`;
  }
}
