import type { PermissionPair } from '@archinest/keycloak';
import { Reflector } from '@nestjs/core';

export interface GrpcAuthOptions {
  requiredRoles?: readonly string[];
  allRolesRequired?: boolean;
  resourceAttributeName?: string;
  resourceType?: string;
  adminRoles?: readonly string[];
  requiredPermissions?: readonly PermissionPair[];
  requireOrganization?: boolean;
}

export const GrpcAuthMetadata = Reflector.createDecorator<GrpcAuthOptions>();
