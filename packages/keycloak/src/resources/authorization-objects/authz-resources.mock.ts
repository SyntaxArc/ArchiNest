import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { permissionsFor } from '../../mocks/stores/authz-evaluate.js';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import type { AuthzPolicy, AuthzQuery, AuthzResource, AuthzScope } from '../authorization/authorization.types.js';
import { AuthzResourcesPort } from './authz-resources.port.js';

export class AuthzResourcesMock extends AuthzResourcesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(clientUuid: string, resource: AuthzResource, skipExists = false): Promise<AuthzResource> {
    const server = this.server(clientUuid);
    if ([...server.resources.values()].some((candidate) => candidate.name === resource.name)) {
      if (skipExists) return { ...(resource.name === undefined ? {} : { name: resource.name }) };
      throw new KeycloakResourceExistsError({ name: resource.name });
    }
    const id: string = randomUUID();
    const created: AuthzResource = {
      ...structuredClone(resource),
      _id: id,
      scopes: (resource.scopes ?? []).map((scope) => this.scope(server, scope)),
    };
    server.resources.set(id, created);
    return structuredClone(created);
  }

  async list(clientUuid: string): Promise<AuthzResource[]> {
    return structuredClone([...this.server(clientUuid).resources.values()]);
  }

  async listFiltered(clientUuid: string, query: AuthzQuery): Promise<AuthzResource[]> {
    const all = await this.list(clientUuid);
    const name = query['name'];
    return name === undefined ? all : all.filter((resource) => resource.name?.includes(String(name)));
  }

  async search(clientUuid: string, name: string): Promise<AuthzResource> {
    const found = (await this.list(clientUuid)).find((resource) => resource.name === name);
    if (found === undefined) throw new KeycloakResourceNotFoundError({ name });
    return found;
  }

  async get(clientUuid: string, resourceId: string): Promise<AuthzResource> {
    return structuredClone(this.require(clientUuid, resourceId));
  }

  async update(clientUuid: string, resourceId: string, resource: AuthzResource): Promise<void> {
    const current = this.require(clientUuid, resourceId);
    const server = this.server(clientUuid);
    server.resources.set(resourceId, {
      ...current,
      ...structuredClone(resource),
      _id: resourceId,
      scopes: resource.scopes?.map((scope) => this.scope(server, scope)) ?? current.scopes ?? [],
    });
  }

  async delete(clientUuid: string, resourceId: string): Promise<void> {
    this.require(clientUuid, resourceId);
    this.server(clientUuid).resources.delete(resourceId);
  }

  async getAttributes(clientUuid: string, resourceId: string): Promise<Record<string, string[]>> {
    return structuredClone(this.require(clientUuid, resourceId).attributes ?? {});
  }

  async listPermissions(clientUuid: string, resourceId: string): Promise<AuthzPolicy[]> {
    this.require(clientUuid, resourceId);
    return structuredClone(permissionsFor(this.server(clientUuid), resourceId, undefined));
  }

  async listScopes(clientUuid: string, resourceId: string): Promise<AuthzScope[]> {
    return structuredClone(this.require(clientUuid, resourceId).scopes ?? []);
  }

  private scope(server: MockResourceServer, wanted: AuthzScope): AuthzScope {
    const found = [...server.scopes.values()].find((scope) => scope.id === wanted.id || scope.name === wanted.name);
    if (found !== undefined) return { ...found };
    const id: string = randomUUID();
    const created = { ...wanted, id };
    server.scopes.set(id, created);
    return { ...created };
  }

  private require(clientUuid: string, resourceId: string): AuthzResource {
    const resource = this.server(clientUuid).resources.get(resourceId);
    if (resource === undefined) throw new KeycloakResourceNotFoundError({ resourceId });
    return resource;
  }

  private server(clientUuid: string): MockResourceServer {
    this.store.requireClient(clientUuid);
    return this.store.authz.of(clientUuid);
  }
}
