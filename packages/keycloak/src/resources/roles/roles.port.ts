import type { KeycloakRole } from './roles.types.js';

export abstract class RolesPort {
  abstract listRealm(search?: string): Promise<KeycloakRole[]>;
  abstract getRealm(name: string): Promise<KeycloakRole>;
  abstract createRealm(role: KeycloakRole): Promise<void>;
  abstract deleteRealm(name: string): Promise<void>;
  abstract listClient(clientId: string): Promise<KeycloakRole[]>;
  abstract createClient(clientId: string, role: KeycloakRole): Promise<void>;
  abstract deleteClient(clientId: string, name: string): Promise<void>;
}
