export interface UserRoleMappings {
  realmRoles: string[];
  clientRoles: Record<string, string[]>;
}

export type RoleView = 'assigned' | 'available' | 'composite';
