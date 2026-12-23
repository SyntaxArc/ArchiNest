import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from './authenticated-user.js';

export interface KeycloakRequestLike {
  headers: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  user?: AuthenticatedUser;
}

export function extractBearerToken(headers: KeycloakRequestLike['headers']): string | undefined {
  const raw = headers['authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined) return undefined;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(value);
  return match?.[1];
}

export abstract class KeycloakTokenExtractor {
  abstract extract(request: KeycloakRequestLike): string | undefined;
}

@Injectable()
export class BearerTokenExtractor extends KeycloakTokenExtractor {
  extract(request: KeycloakRequestLike): string | undefined {
    return extractBearerToken(request.headers);
  }
}
