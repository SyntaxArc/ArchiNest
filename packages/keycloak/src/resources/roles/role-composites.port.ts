import type { KeycloakRole } from './roles.types.js';

export abstract class RoleCompositesPort {
  abstract listOfRealmRole(name: string): Promise<KeycloakRole[]>;
  abstract listRealmRolesOfRealmRole(name: string): Promise<KeycloakRole[]>;
  abstract listClientRolesOfRealmRole(name: string, clientId: string): Promise<KeycloakRole[]>;
  abstract addToRealmRole(name: string, roles: KeycloakRole[]): Promise<void>;
  abstract removeFromRealmRole(name: string, roles: KeycloakRole[]): Promise<void>;
  abstract listOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]>;
  abstract listRealmRolesOfClientRole(clientId: string, name: string): Promise<KeycloakRole[]>;
  abstract listClientRolesOfClientRole(clientId: string, name: string, targetClientId: string): Promise<KeycloakRole[]>;
  abstract addToClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void>;
  abstract removeFromClientRole(clientId: string, name: string, roles: KeycloakRole[]): Promise<void>;
}
