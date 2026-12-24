import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { KeycloakClient } from '../resources/clients/clients.types.js';
import type { KeycloakConnection } from './keycloak.connection.js';
import { asArray } from './payload.js';

export async function resolveClientUuid(
  connection: KeycloakConnection,
  clientId: string,
  realm: string = connection.config.REALM_NAME,
): Promise<string> {
  const key = JSON.stringify([realm, clientId]);
  const known = connection.clientUuids.get(key);
  if (known !== undefined) return known;
  const response = await connection.admin('GET', '/clients', { query: { clientId }, realm });
  const match = asArray<KeycloakClient>(response.data).find((client) => client.clientId === clientId);
  if (match === undefined) throw new KeycloakResourceNotFoundError({ clientId });
  connection.clientUuids.set(key, match.id);
  return match.id;
}
