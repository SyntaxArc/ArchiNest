import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { KeycloakClient } from '../resources/clients/clients.types.js';
import type { KeycloakConnection } from './keycloak.connection.js';
import { asArray } from './payload.js';

export async function resolveClientUuid(connection: KeycloakConnection, clientId: string): Promise<string> {
  const known = connection.clientUuids.get(clientId);
  if (known !== undefined) return known;
  const response = await connection.admin('GET', '/clients', { query: { clientId } });
  const match = asArray<KeycloakClient>(response.data).find((client) => client.clientId === clientId);
  if (match === undefined) throw new KeycloakResourceNotFoundError({ clientId });
  connection.clientUuids.set(clientId, match.id);
  return match.id;
}
