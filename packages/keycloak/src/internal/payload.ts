import type { IncomingHttpHeaders } from 'node:http';
import { KeycloakInternalError } from '@archinest/core';
import type { TokenSet } from '../protocols/oidc/oidc.types.js';

export function segment(value: string): string {
  return encodeURIComponent(value);
}

export function asRecord(data: unknown): Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

export function asArray<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}

export function secretValue(data: unknown): string {
  const value = asRecord(data)['value'];
  return typeof value === 'string' ? value : '';
}

export function toTokenSet(data: unknown): TokenSet {
  const body = asRecord(data);
  const accessToken = body['access_token'];
  if (typeof accessToken !== 'string') {
    throw new KeycloakInternalError({ reason: 'token response carried no access_token' });
  }
  const tokenSet: TokenSet = {
    accessToken,
    tokenType: typeof body['token_type'] === 'string' ? body['token_type'] : 'Bearer',
    expiresIn: typeof body['expires_in'] === 'number' ? body['expires_in'] : 0,
  };
  if (typeof body['refresh_token'] === 'string') tokenSet.refreshToken = body['refresh_token'];
  if (typeof body['id_token'] === 'string') tokenSet.idToken = body['id_token'];
  if (typeof body['refresh_expires_in'] === 'number') tokenSet.refreshExpiresIn = body['refresh_expires_in'];
  if (typeof body['scope'] === 'string') tokenSet.scope = body['scope'];
  if (typeof body['session_state'] === 'string') tokenSet.sessionState = body['session_state'];
  if (typeof body['issued_token_type'] === 'string') tokenSet.issuedTokenType = body['issued_token_type'];
  return tokenSet;
}

export function createdId(response: { headers: IncomingHttpHeaders }): string {
  const location = response.headers['location'];
  const id = typeof location === 'string' ? location.split('/').filter((part) => part !== '').pop() : undefined;
  if (id === undefined) throw new KeycloakInternalError({ reason: 'create response carried no Location header' });
  return decodeURIComponent(id);
}
