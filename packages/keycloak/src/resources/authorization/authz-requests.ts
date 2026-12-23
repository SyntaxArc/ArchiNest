import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { adminGet } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';

export async function authzCreate<T extends { name?: string }>(
  connection: KeycloakConnection,
  path: string,
  json: T,
  skipExists = false,
): Promise<T> {
  try {
    const response = await connection.admin('POST', path, { json, creating: true });
    return response.data as T;
  } catch (error) {
    if (skipExists && error instanceof KeycloakResourceExistsError) return { name: json.name } as T;
    throw error;
  }
}

export async function authzSearch<T>(connection: KeycloakConnection, path: string, name: string): Promise<T> {
  const found = await adminGet<T | '' | undefined>(connection, path, { name });
  if (found === undefined || found === null || found === '') throw new KeycloakResourceNotFoundError({ name });
  return found;
}
