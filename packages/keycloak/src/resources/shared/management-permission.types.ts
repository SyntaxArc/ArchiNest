export interface ManagementPermission {
  enabled: boolean;
  resource?: string;
  scopePermissions?: Record<string, string>;
}
