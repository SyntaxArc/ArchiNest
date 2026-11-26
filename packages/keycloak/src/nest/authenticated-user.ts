export type TokenClaims = Readonly<Record<string, unknown>>;

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function readRoles(container: unknown): string[] {
  if (typeof container !== 'object' || container === null) return [];
  return asStringList((container as Record<string, unknown>)['roles']);
}

function readClientRoles(resourceAccess: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (typeof resourceAccess !== 'object' || resourceAccess === null) return result;
  for (const [clientId, container] of Object.entries(resourceAccess)) {
    result[clientId] = readRoles(container);
  }
  return result;
}

export class AuthenticatedUser {
  readonly sub: string;
  readonly actorId: string;
  readonly username: string | undefined;
  readonly email: string | undefined;
  readonly emailVerified: boolean;
  readonly name: string | undefined;
  readonly givenName: string | undefined;
  readonly familyName: string | undefined;
  readonly realmRoles: readonly string[];
  readonly clientRoles: Readonly<Record<string, readonly string[]>>;
  readonly scopes: readonly string[];
  readonly sessionId: string | undefined;
  readonly authorizedParty: string | undefined;
  readonly expiresAt: number | undefined;
  readonly claims: TokenClaims;

  private constructor(claims: TokenClaims) {
    const sub = asString(claims['sub']);
    if (sub === undefined) throw new TypeError('token claims carry no sub');
    this.sub = sub;
    this.actorId = sub;
    this.username = asString(claims['preferred_username']);
    this.email = asString(claims['email']);
    this.emailVerified = claims['email_verified'] === true;
    this.name = asString(claims['name']);
    this.givenName = asString(claims['given_name']);
    this.familyName = asString(claims['family_name']);
    this.realmRoles = readRoles(claims['realm_access']);
    this.clientRoles = readClientRoles(claims['resource_access']);
    const scope = asString(claims['scope']);
    this.scopes = scope === undefined ? [] : scope.split(/\s+/).filter((item) => item !== '');
    this.sessionId = asString(claims['sid']);
    this.authorizedParty = asString(claims['azp']);
    this.expiresAt = typeof claims['exp'] === 'number' ? claims['exp'] : undefined;
    this.claims = claims;
  }

  static fromClaims(claims: TokenClaims): AuthenticatedUser {
    return new AuthenticatedUser(claims);
  }

  hasRealmRole(role: string): boolean {
    return this.realmRoles.includes(role);
  }

  hasClientRole(clientId: string, role: string): boolean {
    return this.clientRoles[clientId]?.includes(role) ?? false;
  }

  hasRole(role: string, clientId?: string): boolean {
    return this.hasRealmRole(role) || (clientId !== undefined && this.hasClientRole(clientId, role));
  }

  hasAnyRole(roles: readonly string[], clientId?: string): boolean {
    return roles.some((role) => this.hasRole(role, clientId));
  }

  hasAllRoles(roles: readonly string[], clientId?: string): boolean {
    return roles.every((role) => this.hasRole(role, clientId));
  }

  hasScope(scope: string): boolean {
    return this.scopes.includes(scope);
  }

  hasAllScopes(scopes: readonly string[]): boolean {
    return scopes.every((scope) => this.hasScope(scope));
  }
}
