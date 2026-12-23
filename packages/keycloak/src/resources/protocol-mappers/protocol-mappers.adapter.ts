import type { ProtocolMapperRequest } from '@archinest/core';
import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { ProtocolMappersPort } from './protocol-mappers.port.js';
import type { KeycloakProtocolMapper, MapperOwner } from './protocol-mappers.types.js';

function at(owner: MapperOwner, ownerId: string): string {
  const root = owner === 'client' ? 'clients' : 'client-scopes';
  return `/${root}/${segment(ownerId)}/protocol-mappers`;
}

export class ProtocolMappersAdapter extends ProtocolMappersPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  list(owner: MapperOwner, ownerId: string): Promise<KeycloakProtocolMapper[]> {
    return adminList(this.connection, `${at(owner, ownerId)}/models`);
  }

  listByProtocol(owner: MapperOwner, ownerId: string, protocol: string): Promise<KeycloakProtocolMapper[]> {
    return adminList(this.connection, `${at(owner, ownerId)}/protocol/${segment(protocol)}`);
  }

  get(owner: MapperOwner, ownerId: string, mapperId: string): Promise<KeycloakProtocolMapper> {
    return adminGet(this.connection, `${at(owner, ownerId)}/models/${segment(mapperId)}`);
  }

  add(owner: MapperOwner, ownerId: string, mapper: ProtocolMapperRequest): Promise<string> {
    return adminCreate(this.connection, `${at(owner, ownerId)}/models`, mapper);
  }

  async addMany(owner: MapperOwner, ownerId: string, mappers: ProtocolMapperRequest[]): Promise<void> {
    await this.connection.admin('POST', `${at(owner, ownerId)}/add-models`, { json: mappers, creating: true });
  }

  async update(owner: MapperOwner, ownerId: string, mapperId: string, mapper: ProtocolMapperRequest): Promise<void> {
    await this.connection.admin('PUT', `${at(owner, ownerId)}/models/${segment(mapperId)}`, {
      json: { ...mapper, id: mapperId },
    });
  }

  async delete(owner: MapperOwner, ownerId: string, mapperId: string): Promise<void> {
    await this.connection.admin('DELETE', `${at(owner, ownerId)}/models/${segment(mapperId)}`);
  }
}
