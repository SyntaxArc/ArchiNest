import type { UmaPermission } from './uma.types.js';

export function permissionText({ resource = '', scope }: UmaPermission): string {
  return scope === undefined ? resource : `${resource}#${scope}`;
}
