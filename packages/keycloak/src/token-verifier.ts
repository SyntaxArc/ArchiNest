import { createLocalJWKSet, errors, jwtVerify } from 'jose';
import type { JSONWebKeySet, JWTPayload, JWTVerifyGetKey } from 'jose';
import { KeycloakInvalidTokenError, KeycloakTokenExpiredError } from './keycloak.errors.js';

export const ASYMMETRIC_ALGORITHMS: readonly string[] = [
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
  'ES256',
  'ES384',
  'ES512',
  'EdDSA',
];

export class JwksProvider {
  private keySet: JWTVerifyGetKey | undefined;
  private fetchedAt = 0;
  private inflight: Promise<JWTVerifyGetKey> | undefined;

  constructor(
    private readonly fetchJwks: () => Promise<JSONWebKeySet>,
    private readonly ttlSeconds: number,
    private readonly minRefetchSeconds: number,
    private readonly now: () => number = Date.now,
  ) {}

  async getKeys(): Promise<JWTVerifyGetKey> {
    if (this.keySet !== undefined && this.now() - this.fetchedAt < this.ttlSeconds * 1000) return this.keySet;
    return this.load();
  }

  async refreshIfAllowed(): Promise<JWTVerifyGetKey | undefined> {
    if (this.inflight !== undefined) return this.inflight;
    if (this.keySet !== undefined && this.now() - this.fetchedAt < this.minRefetchSeconds * 1000) return undefined;
    return this.load();
  }

  invalidate(): void {
    this.keySet = undefined;
    this.fetchedAt = 0;
  }

  private load(): Promise<JWTVerifyGetKey> {
    this.inflight ??= this.fetchJwks()
      .then((jwks) => {
        this.keySet = createLocalJWKSet(jwks);
        this.fetchedAt = this.now();
        return this.keySet;
      })
      .finally(() => {
        this.inflight = undefined;
      });
    return this.inflight;
  }
}

export interface TokenVerifierOptions {
  issuer: string | undefined;
  audience: string | undefined;
  leewaySeconds: number;
}

export class TokenVerifier {
  constructor(
    private readonly keys: JwksProvider,
    private readonly options: TokenVerifierOptions,
  ) {}

  async verify(token: string, audience?: string | string[]): Promise<JWTPayload> {
    const first = await this.keys.getKeys();
    try {
      return await this.run(token, first, audience);
    } catch (error) {
      if (!(error instanceof errors.JWKSNoMatchingKey)) throw this.translate(error);
    }
    const refreshed = await this.keys.refreshIfAllowed();
    if (refreshed === undefined) throw new KeycloakInvalidTokenError({ reason: 'unknown signing key' });
    try {
      return await this.run(token, refreshed, audience);
    } catch (error) {
      throw this.translate(error);
    }
  }

  private async run(token: string, keys: JWTVerifyGetKey, audience?: string | string[]): Promise<JWTPayload> {
    const effectiveAudience = audience ?? this.options.audience;
    const { payload } = await jwtVerify(token, keys, {
      algorithms: [...ASYMMETRIC_ALGORITHMS],
      clockTolerance: this.options.leewaySeconds,
      ...(this.options.issuer === undefined ? {} : { issuer: this.options.issuer }),
      ...(effectiveAudience === undefined ? {} : { audience: effectiveAudience }),
    });
    if (payload['typ'] !== 'Bearer') {
      throw new KeycloakInvalidTokenError({ reason: 'token is not a bearer access token' });
    }
    return payload;
  }

  private translate(error: unknown): unknown {
    if (error instanceof errors.JWTExpired) return new KeycloakTokenExpiredError(undefined, { cause: error });
    if (error instanceof errors.JOSEError) {
      return new KeycloakInvalidTokenError({ reason: error.code }, { cause: error });
    }
    return error;
  }
}
