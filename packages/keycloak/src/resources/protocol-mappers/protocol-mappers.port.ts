import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MapperFields, MapperValues, ProtocolMapperDefinition, ProtocolMapperRequest } from '@archinest/core';
import type { KeycloakProtocolMapper, MapperOwner } from './protocol-mappers.types.js';

export abstract class ProtocolMappersPort {
  abstract list(owner: MapperOwner, ownerId: string): Promise<KeycloakProtocolMapper[]>;
  abstract listByProtocol(owner: MapperOwner, ownerId: string, protocol: string): Promise<KeycloakProtocolMapper[]>;
  abstract get(owner: MapperOwner, ownerId: string, mapperId: string): Promise<KeycloakProtocolMapper>;
  abstract add(owner: MapperOwner, ownerId: string, mapper: ProtocolMapperRequest): Promise<string>;
  abstract addMany(owner: MapperOwner, ownerId: string, mappers: ProtocolMapperRequest[]): Promise<void>;
  abstract update(owner: MapperOwner, ownerId: string, mapperId: string, mapper: ProtocolMapperRequest): Promise<void>;
  abstract delete(owner: MapperOwner, ownerId: string, mapperId: string): Promise<void>;

  addWithConfig<TFields extends MapperFields>(
    owner: MapperOwner,
    ownerId: string,
    name: string,
    definition: ProtocolMapperDefinition<TFields>,
    values?: Partial<MapperValues<TFields>>,
  ): Promise<string> {
    return this.add(owner, ownerId, definition.toMapper(name, values));
  }

  updateConfig<TFields extends MapperFields>(
    owner: MapperOwner,
    ownerId: string,
    mapperId: string,
    name: string,
    definition: ProtocolMapperDefinition<TFields>,
    values?: Partial<MapperValues<TFields>>,
  ): Promise<void> {
    return this.update(owner, ownerId, mapperId, definition.toMapper(name, values));
  }

  async getConfig<TFields extends MapperFields>(
    owner: MapperOwner,
    ownerId: string,
    mapperId: string,
    definition: ProtocolMapperDefinition<TFields>,
  ): Promise<MapperValues<TFields>> {
    const mapper = await this.get(owner, ownerId, mapperId);
    if (mapper.protocolMapper !== definition.protocolMapper) {
      throw new KeycloakResourceNotFoundError({ mapperId, protocolMapper: definition.protocolMapper });
    }
    return definition.fromConfig(mapper.config);
  }
}
