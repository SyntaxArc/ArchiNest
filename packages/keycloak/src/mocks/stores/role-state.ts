import type { ManagementPermission } from '../../resources/shared/management-permission.types.js';

export class RoleState {
  readonly composites = new Map<string, Set<string>>();
  readonly permissions = new Map<string, ManagementPermission>();

  clear(): void {
    this.composites.clear();
    this.permissions.clear();
  }

  permission(key: string): ManagementPermission {
    return { ...(this.permissions.get(key) ?? { enabled: false }) };
  }

  setPermission(key: string, permission: ManagementPermission): ManagementPermission {
    this.permissions.set(key, { ...this.permission(key), ...permission });
    return this.permission(key);
  }
}
