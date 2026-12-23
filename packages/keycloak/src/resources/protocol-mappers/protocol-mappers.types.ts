import type { ProtocolMapperRequest } from '@archinest/core';

export interface KeycloakProtocolMapper extends ProtocolMapperRequest {
  id: string;
}

export type MapperOwner = 'client' | 'client-scope';
