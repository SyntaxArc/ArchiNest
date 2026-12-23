import type {
  UmaPermission,
  UmaPolicy,
  UmaPolicyFilter,
  UmaResource,
  UmaResourceFilter,
  UmaResourceInput,
  UmaTicket,
} from './uma.types.js';

export abstract class UmaPort {
  abstract createResource(input: UmaResourceInput): Promise<UmaResource>;
  abstract getResource(resourceId: string): Promise<UmaResource>;
  abstract updateResource(resourceId: string, input: UmaResourceInput): Promise<void>;
  abstract deleteResource(resourceId: string): Promise<void>;
  abstract listResources(): Promise<UmaResource[]>;
  abstract listResourceIds(filter?: UmaResourceFilter): Promise<string[]>;
  abstract createPolicy(resourceId: string, policy: UmaPolicy): Promise<UmaPolicy>;
  abstract updatePolicy(policyId: string, policy: UmaPolicy): Promise<void>;
  abstract deletePolicy(policyId: string): Promise<void>;
  abstract queryPolicies(filter?: UmaPolicyFilter): Promise<UmaPolicy[]>;
  abstract createPermissionTicket(permissions: readonly UmaPermission[]): Promise<UmaTicket>;
  abstract permissionsCheck(
    accessToken: string,
    permissions: readonly UmaPermission[],
    extra?: Record<string, string>,
  ): Promise<boolean>;
}
