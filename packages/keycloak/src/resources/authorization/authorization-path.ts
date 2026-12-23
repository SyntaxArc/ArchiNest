import { segment } from '../../internal/payload.js';

export function authzPath(clientUuid: string, suffix = ''): string {
  return `/clients/${segment(clientUuid)}/authz/resource-server${suffix}`;
}
