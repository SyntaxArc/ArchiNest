import { randomUUID } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import { InvalidTokenError, TokenExpiredError } from '../../models/errors/auth.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { BaseConfig } from '../../configs/base.config.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { jwtKey } from './jwt-key.js';

export type JwtTokenType = 'access' | 'refresh';

export interface CreateTokenOptions {
  type: JwtTokenType;
  expiresInSeconds: number;
  claims?: Record<string, unknown>;
}

const RESERVED_CLAIMS: readonly string[] = ['iss', 'aud', 'jti', 'sub', 'type', 'token_version'];
const REQUIRED_CLAIMS: readonly string[] = ['exp', 'iat', 'nbf', 'aud', 'iss', 'sub', 'type', 'token_version'];
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

function refused(argumentName: string, details: Record<string, unknown> = {}): InvalidArgumentError {
  return new InvalidArgumentError({ argument: argumentName, ...details });
}

export class JwtUtils {
  constructor(private readonly config: AuthConfigSection = BaseConfig.globalConfig().AUTH) {
    if (config.SECRET_KEY === '') throw refused('AUTH__SECRET_KEY');
  }

  async createToken(subject: string, options: CreateTokenOptions): Promise<string> {
    if (subject === '') throw refused('subject');
    if (!(options.expiresInSeconds > 0)) throw refused('expiresInSeconds');
    const claims = options.claims ?? {};
    const reservedClaims = RESERVED_CLAIMS.filter((claim) => Object.hasOwn(claims, claim)).sort();
    if (reservedClaims.length > 0) throw refused('claims', { reservedClaims });
    const { algorithm, key } = jwtKey(this.config, 'sign');
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      sub: subject,
      type: options.type,
      token_version: this.config.JWT.TOKEN_VERSION,
      iss: this.config.JWT.ISSUER,
      aud: this.config.JWT.AUDIENCE,
      iat: now,
      nbf: now,
      exp: now + options.expiresInSeconds,
      ...(this.config.JWT.ENABLE_JTI_CLAIM ? { jti: randomUUID() } : {}),
      ...claims,
    })
      .setProtectedHeader({ alg: algorithm, typ: 'JWT' })
      .sign(key);
  }

  createAccessToken(userId: string, additionalClaims?: Record<string, unknown>): Promise<string> {
    return this.createToken(userId, {
      type: 'access',
      expiresInSeconds: this.config.JWT.ACCESS_TOKEN_EXPIRES_IN,
      ...(additionalClaims === undefined ? {} : { claims: additionalClaims }),
    });
  }

  createRefreshToken(userId: string, additionalClaims?: Record<string, unknown>): Promise<string> {
    return this.createToken(userId, {
      type: 'refresh',
      expiresInSeconds: this.config.JWT.REFRESH_TOKEN_EXPIRES_IN,
      ...(additionalClaims === undefined ? {} : { claims: additionalClaims }),
    });
  }

  async decodeToken(token: string, expectedType?: JwtTokenType): Promise<JWTPayload> {
    const { algorithm, key } = jwtKey(this.config, 'verify');
    const leeway = this.config.JWT.LEEWAY;
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, key, {
        algorithms: [algorithm],
        issuer: this.config.JWT.ISSUER,
        audience: this.config.JWT.AUDIENCE,
        clockTolerance: leeway,
        requiredClaims: [...REQUIRED_CLAIMS, ...(this.config.JWT.ENABLE_JTI_CLAIM ? ['jti'] : [])],
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw new TokenExpiredError(undefined, { cause: error });
      throw new InvalidTokenError(undefined, { cause: error });
    }
    if (typeof payload.iat !== 'number' || payload.iat > Math.floor(Date.now() / 1000) + leeway) {
      throw new InvalidTokenError({ reason: 'token was issued in the future' });
    }
    if (expectedType !== undefined && payload['type'] !== expectedType) {
      throw new InvalidTokenError({ reason: `expected a ${expectedType} token` });
    }
    if (payload['token_version'] !== this.config.JWT.TOKEN_VERSION) {
      throw new InvalidTokenError({ reason: 'token version is no longer accepted' });
    }
    return payload;
  }

  verifyAccessToken(token: string): Promise<JWTPayload> {
    return this.decodeToken(token, 'access');
  }

  verifyRefreshToken(token: string): Promise<JWTPayload> {
    return this.decodeToken(token, 'refresh');
  }

  extractUserUuid(payload: JWTPayload): string {
    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) {
      throw new InvalidTokenError({ reason: 'token carries no user UUID' });
    }
    return payload.sub;
  }

  async getTokenExpiry(token: string): Promise<Date> {
    const payload = await this.decodeToken(token);
    return new Date((payload.exp as number) * 1000);
  }
}
