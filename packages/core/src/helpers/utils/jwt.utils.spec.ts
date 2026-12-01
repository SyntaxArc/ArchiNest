import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { InvalidTokenError, TokenExpiredError } from '../../models/errors/auth.errors.js';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { JwtUtils } from './jwt.utils.js';

function config(overrides: Partial<AuthConfigSection> = {}): AuthConfigSection {
  return Object.assign(new AuthConfigSection(), { JWT_SECRET_KEY: 'k'.repeat(40) }, overrides);
}

describe('JwtUtils', () => {
  it('refuses to start without a secret', () => {
    expect(() => new JwtUtils(new AuthConfigSection())).toThrow(InvalidTokenError);
  });

  it('creates and verifies access tokens with extra claims', async () => {
    const jwt = new JwtUtils(config({ JWT_ISSUER: 'archinest' }));

    const token = await jwt.createAccessToken('user-1', { role: 'admin' });
    const payload = await jwt.verifyAccessToken(token);

    expect(payload.sub).toBe('user-1');
    expect(payload.iss).toBe('archinest');
    expect(payload['role']).toBe('admin');
    expect(payload['type']).toBe('access');
    expect(jwt.extractUserUuid(payload)).toBe('user-1');
  });

  it('keeps access and refresh tokens apart', async () => {
    const jwt = new JwtUtils(config());
    const access = await jwt.createAccessToken('u');
    const refresh = await jwt.createRefreshToken('u');

    await expect(jwt.verifyRefreshToken(refresh)).resolves.toMatchObject({ type: 'refresh' });
    await expect(jwt.verifyRefreshToken(access)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.verifyAccessToken(refresh)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.decodeToken(refresh)).resolves.toMatchObject({ sub: 'u' });
  });

  it('reports the expiry using the configured lifetimes', async () => {
    const jwt = new JwtUtils(config({ ACCESS_TOKEN_EXPIRES_IN_SECONDS: 120, REFRESH_TOKEN_EXPIRES_IN_SECONDS: 7200 }));

    const access = await jwt.getTokenExpiry(await jwt.createAccessToken('u'));
    const refresh = await jwt.getTokenExpiry(await jwt.createRefreshToken('u'));

    expect(access.getTime() - Date.now()).toBeGreaterThan(110_000);
    expect(access.getTime() - Date.now()).toBeLessThanOrEqual(120_000);
    expect(refresh.getTime() - Date.now()).toBeGreaterThan(7_100_000);
  });

  it('maps expiry, tampering, a foreign secret, a foreign issuer and a missing subject', async () => {
    const jwt = new JwtUtils(config({ JWT_ISSUER: 'archinest' }));
    const expired = await jwt.createToken('u', { type: 'access', expiresInSeconds: -60 });
    const valid = await jwt.createAccessToken('u');
    const foreign = await new JwtUtils(config({ JWT_SECRET_KEY: 'z'.repeat(40), JWT_ISSUER: 'archinest' })).createAccessToken('u');
    const otherIssuer = await new JwtUtils(config({ JWT_ISSUER: 'someone' })).createAccessToken('u');

    await expect(jwt.verifyAccessToken(expired)).rejects.toBeInstanceOf(TokenExpiredError);
    await expect(jwt.verifyAccessToken(`${valid.slice(0, -3)}abc`)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.verifyAccessToken(foreign)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.verifyAccessToken(otherIssuer)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.verifyAccessToken('garbage')).rejects.toBeInstanceOf(InvalidTokenError);
    expect(() => jwt.extractUserUuid({})).toThrow(InvalidTokenError);
  });

  it('rejects tokens signed with another algorithm and tokens without an expiry', async () => {
    const jwt = new JwtUtils(config());
    const key = new TextEncoder().encode('k'.repeat(40));
    const hs512 = await new SignJWT({ type: 'access' }).setProtectedHeader({ alg: 'HS512' }).setSubject('u').sign(key);
    const unlimited = await new SignJWT({ type: 'access' }).setProtectedHeader({ alg: 'HS256' }).setSubject('u').sign(key);

    await expect(jwt.verifyAccessToken(hs512)).rejects.toBeInstanceOf(InvalidTokenError);
    await expect(jwt.getTokenExpiry(unlimited)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('keeps the original error as the cause', async () => {
    const jwt = new JwtUtils(config());

    await expect(jwt.verifyAccessToken('garbage')).rejects.toHaveProperty('cause');
  });
});
