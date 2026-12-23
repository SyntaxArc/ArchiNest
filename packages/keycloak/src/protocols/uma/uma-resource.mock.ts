import { randomUUID } from 'node:crypto';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import type { AuthzResource, AuthzScope } from '../../resources/authorization/authorization.types.js';
import type { UmaResourceInput, UmaScope } from './uma.types.js';

function scopeOf(server: MockResourceServer, wanted: string | UmaScope): AuthzScope {
  const name = typeof wanted === 'string' ? wanted : (wanted.name ?? '');
  const found = [...server.scopes.values()].find((scope) => scope.name === name);
  if (found !== undefined) return { ...found };
  const created = { id: randomUUID() as string, name };
  server.scopes.set(created.id, created);
  return { ...created };
}

export function toUmaResource(
  server: MockResourceServer,
  id: string,
  owner: { id: string; name: string },
  input: UmaResourceInput,
): AuthzResource {
  const { scopes, resource_scopes, owner: _owner, ...rest } = structuredClone(input);
  const wanted = resource_scopes ?? scopes;
  return {
    ...rest,
    _id: id,
    owner,
    ...(wanted === undefined ? {} : { scopes: wanted.map((scope) => scopeOf(server, scope)) }),
  };
}
