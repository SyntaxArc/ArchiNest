import { Reflector } from '@nestjs/core';

export interface GrpcAuthOptions {
  requiredRoles?: readonly string[];
  allRolesRequired?: boolean;
  resourceAttributeName?: string;
  adminRoles?: readonly string[];
}

export const GrpcAuthMetadata = Reflector.createDecorator<GrpcAuthOptions>();
