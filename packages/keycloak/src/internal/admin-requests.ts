import type { KeycloakConnection, KeycloakRequest } from './keycloak.connection.js';
import { asArray, createdId } from './payload.js';

export type Query = NonNullable<KeycloakRequest['query']>;

export async function adminGet<T>(connection: KeycloakConnection, path: string, query?: object): Promise<T> {
  const response = await connection.admin('GET', path, query === undefined ? {} : { query: query as Query });
  return response.data as T;
}

export async function adminList<T>(connection: KeycloakConnection, path: string, query?: object): Promise<T[]> {
  return asArray<T>(await adminGet(connection, path, query));
}

export async function adminCreate(connection: KeycloakConnection, path: string, json: unknown): Promise<string> {
  return createdId(await connection.admin('POST', path, { json, creating: true }));
}
