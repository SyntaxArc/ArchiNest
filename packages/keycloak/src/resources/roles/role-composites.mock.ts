import type { MockStore } from '../../mocks/mock-store.js';
import { RoleCompositesPort } from './role-composites.port.js';
import type { KeycloakRole } from './roles.types.js';

export class RoleCompositesMock extends RoleCompositesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async listOfRealmRole(name: string): Promise<KeycloakRole[]> {
    return this.list(this.realmKey(name));
  }

  async listRealmRolesOfRealmRole(name: string): Promise<KeycloakRole[]> {
    return this.list(this.realmKey(name)).filter((role) => role.clientRole !== true);
  }

  async listClientRolesOfRealmRole(name: string, clientId: string): Promise<KeycloakRole[]> {
    return this.ofClient(this.list(this.realmKey(name)), clientId);
  }

  async addToRealmRole(name: string, roles: KeycloakRole[]): Promise<void> {
    this.add(this.realmKey(name), roles);
    this.store.requireRealmRole(name).composite = true;
  }

  async addToRealmRoleByName(name: string, roleNames: string[]): Promise<void> {
    const roles = roleNames.flatMap((roleName) => this.store.realmRoles.get(roleName) ?? []);
    if (roles.length > 0) await this.addToRealmRole(name, roles);
  }

  async removeFromRealmRole(name: string, roles: KeycloakRole[]): Promise<void> {
    this.remove(this.realmKey(name), roles);
    this.store.requireRealmRole(name).composite = (this.store.role.composites.get(this.realmKey(name))?.size ?? 0) > 0;
  }

  async listOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]> {
    return this.list(this.clientKey(clientId, name));
  }

  async listRealmRolesOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]> {
    return this.list(this.clientKey(clientId, name)).filter((role) => role.clientRole !== true);
  }

  async listClientRolesOfClientRole(clientId: string, name: string, targetClientId: string): Promise<KeycloakRole[]> {
    return this.ofClient(this.list(this.clientKey(clientId, name)), targetClientId);
  }

  async addToClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void> {
    this.add(this.clientKey(clientId, name), roles);
  }

  async addToClientRoleByName(clientId: string, name: string, roleNames: string[]): Promise<void> {
    const known = this.store.clientByClientId(clientId).roles;
    await this.addToClientRole(clientId, name, roleNames.flatMap((roleName) => known.get(roleName) ?? []));
  }

  async removeFromClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void> {
    this.remove(this.clientKey(clientId, name), roles);
  }

  private realmKey(name: string): string {
    this.store.requireRealmRole(name);
    return `realm:${name}`;
  }

  private clientKey(clientId: string, name: string): string {
    const role = this.store.clientByClientId(clientId).roles.get(name);
    this.store.requireRole(role?.id ?? name);
    return `client:${clientId}:${name}`;
  }

  private list(key: string): KeycloakRole[] {
    return [...(this.store.role.composites.get(key) ?? [])].flatMap((id) => this.store.findRole(id) ?? []).map((role) => ({ ...role }));
  }

  private ofClient(roles: KeycloakRole[], clientId: string): KeycloakRole[] {
    const known = new Set([...this.store.clientByClientId(clientId).roles.values()].map((role) => role.id));
    return roles.filter((role) => known.has(role.id));
  }

  private add(key: string, roles: KeycloakRole[]): void {
    const members = this.store.role.composites.get(key) ?? new Set<string>();
    for (const role of roles) members.add(this.store.requireRole(role.id ?? role.name).id ?? role.name);
    this.store.role.composites.set(key, members);
  }

  private remove(key: string, roles: KeycloakRole[]): void {
    const members = this.store.role.composites.get(key);
    for (const role of roles) members?.delete(this.store.requireRole(role.id ?? role.name).id ?? role.name);
  }
}
