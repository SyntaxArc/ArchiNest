import { errors, jwtVerify, SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import { InvalidTokenError, TokenExpiredError } from '../../models/errors/auth.errors.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';

export type JwtTokenType = 'access' | 'refresh';

export interface CreateTokenOptions {
  type: JwtTokenType;
  expiresInSeconds: number;
  claims?: Record<string, unknown>;
}

export class JwtUtils {
  private readonly key: Uint8Array;

  constructor(private readonly config: AuthConfigSection) {
    if (config.JWT_SECRET_KEY === '') throw new InvalidTokenError({ reason: 'AUTH__JWT_SECRET_KEY is not configured' });
    this.key = new TextEncoder().encode(config.JWT_SECRET_KEY);
  }

  async createToken(subject: string, options: CreateTokenOptions): Promise<string> {
    const builder = new SignJWT({ ...options.claims, type: options.type })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(subject)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + options.expiresInSeconds);
    if (this.config.JWT_ISSUER !== '') builder.setIssuer(this.config.JWT_ISSUER);
    return builder.sign(this.key);
  }

  createAccessToken(userId: string, additionalClaims?: Record<string, unknown>): Promise<string> {
    return this.createToken(userId, {
      type: 'access',
      expiresInSeconds: this.config.ACCESS_TOKEN_EXPIRES_IN_SECONDS,
      ...(additionalClaims === undefined ? {} : { claims: additionalClaims }),
    });
  }

  createRefreshToken(userId: string, additionalClaims?: Record<string, unknown>): Promise<string> {
    return this.createToken(userId, {
      type: 'refresh',
      expiresInSeconds: this.config.REFRESH_TOKEN_EXPIRES_IN_SECONDS,
      ...(additionalClaims === undefined ? {} : { claims: additionalClaims }),
    });
  }

  async decodeToken(token: string, expectedType?: JwtTokenType): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        ...(this.config.JWT_ISSUER === '' ? {} : { issuer: this.config.JWT_ISSUER }),
      });
      if (expectedType !== undefined && payload['type'] !== expectedType) {
        throw new InvalidTokenError({ reason: `expected a ${expectedType} token` });
      }
      return payload;
    } catch (error) {
      if (error instanceof InvalidTokenError) throw error;
      if (error instanceof errors.JWTExpired) throw new TokenExpiredError(undefined, { cause: error });
      throw new InvalidTokenError(undefined, { cause: error });
    }
  }

  verifyAccessToken(token: string): Promise<JWTPayload> {
    return this.decodeToken(token, 'access');
  }

  verifyRefreshToken(token: string): Promise<JWTPayload> {
    return this.decodeToken(token, 'refresh');
  }

  extractUserUuid(payload: JWTPayload): string {
    if (typeof payload.sub !== 'string' || payload.sub === '') {
      throw new InvalidTokenError({ reason: 'token carries no subject' });
    }
    return payload.sub;
  }

  async getTokenExpiry(token: string): Promise<Date> {
    const payload = await this.decodeToken(token);
    if (payload.exp === undefined) throw new InvalidTokenError({ reason: 'token carries no expiry' });
    return new Date(payload.exp * 1000);
  }
}
