import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { ProtocolMapperRequest } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { ProtocolMappersPort } from './protocol-mappers.port.js';
import type { KeycloakProtocolMapper, MapperOwner } from './protocol-mappers.types.js';

export class ProtocolMappersMock extends ProtocolMappersPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(owner: MapperOwner, ownerId: string): Promise<KeycloakProtocolMapper[]> {
    return [...this.of(owner, ownerId).values()].map((mapper) => structuredClone(mapper));
  }

  async listByProtocol(owner: MapperOwner, ownerId: string, protocol: string): Promise<KeycloakProtocolMapper[]> {
    return (await this.list(owner, ownerId)).filter((mapper) => mapper.protocol === protocol);
  }

  async get(owner: MapperOwner, ownerId: string, mapperId: string): Promise<KeycloakProtocolMapper> {
    const mapper = this.of(owner, ownerId).get(mapperId);
    if (mapper === undefined) throw new KeycloakResourceNotFoundError({ mapperId });
    return structuredClone(mapper);
  }

  async add(owner: MapperOwner, ownerId: string, mapper: ProtocolMapperRequest): Promise<string> {
    const mappers = this.of(owner, ownerId);
    if ([...mappers.values()].some((known) => known.name === mapper.name)) {
      throw new KeycloakResourceExistsError({ name: mapper.name });
    }
    const id: string = randomUUID();
    mappers.set(id, { ...structuredClone(mapper), id });
    return id;
  }

  async addMany(owner: MapperOwner, ownerId: string, mappers: ProtocolMapperRequest[]): Promise<void> {
    for (const mapper of mappers) await this.add(owner, ownerId, mapper);
  }

  async update(owner: MapperOwner, ownerId: string, mapperId: string, mapper: ProtocolMapperRequest): Promise<void> {
    await this.get(owner, ownerId, mapperId);
    this.of(owner, ownerId).set(mapperId, { ...structuredClone(mapper), id: mapperId });
  }

  async delete(owner: MapperOwner, ownerId: string, mapperId: string): Promise<void> {
    await this.get(owner, ownerId, mapperId);
    this.of(owner, ownerId).delete(mapperId);
  }

  private of(owner: MapperOwner, ownerId: string): Map<string, KeycloakProtocolMapper> {
    if (owner === 'client') this.store.requireClient(ownerId);
    else if (!this.store.scope.scopes.has(ownerId)) throw new KeycloakResourceNotFoundError({ scopeId: ownerId });
    return this.store.scope.mappersOf(`${owner === 'client' ? 'client' : 'scope'}:${ownerId}`);
  }
}
