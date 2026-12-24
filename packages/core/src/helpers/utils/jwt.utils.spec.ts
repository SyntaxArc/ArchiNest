import { generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it } from 'vitest';
import { InvalidTokenError, TokenExpiredError } from '../../models/errors/auth.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { BaseConfig } from '../../configs/base.config.js';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import type { JwtConfigSection } from '../../configs/sections/auth.section.js';
import { JwtUtils } from './jwt.utils.js';

function config(jwt: Partial<JwtConfigSection> = {}, secret = 'k'.repeat(40)): AuthConfigSection {
  const section = new AuthConfigSection();
  section.SECRET_KEY = secret;
  Object.assign(section.JWT, jwt);
  return section;
}

describe('JwtUtils', () => {
  it('refuses to start without a secret', () => {
    expect(() => new JwtUtils(new AuthConfigSection())).toThrow(InvalidArgumentError);
  });

  it('creates and verifies access tokens with extra claims', async () => {
    const jwt = new JwtUtils(config({ ISSUER: 'archinest' }));

    const token = await jwt.createAccessToken('0b6f4a4e-1a0f-4c6e-9a57-0d1f6a2f9b10', { role: 'admin' });
    const payload = await jwt.verifyAccessToken(token);

    expect(payload.sub).toBe('0b6f4a4e-1a0f-4c6e-9a57-0d1f6a2f9b10');
    expect(payload.iss).toBe('archinest');
    expect(payload['role']).toBe('admin');
    expect(payload['type']).toBe('access');
    expect(jwt.extractUserUuid(payload)).toBe('0b6f4a4e-1a0f-4c6e-9a57-0d1f6a2f9b10');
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
    const jwt = new JwtUtils(config({ ACCESS_TOKEN_EXPIRES_IN: 120, REFRESH_TOKEN_EXPIRES_IN: 7200 }));

    const access = await jwt.getTokenExpiry(await jwt.createAccessToken('u'));
    const refresh = await jwt.getTokenExpiry(await jwt.createRefreshToken('u'));

    expect(access.getTime() - Date.now()).toBeGreaterThan(110_000);
    expect(access.getTime() - Date.now()).toBeLessThanOrEqual(120_000);
    expect(refresh.getTime() - Date.now()).toBeGreaterThan(7_100_000);
  });

  it('maps expiry, tampering, a foreign secret, a foreign issuer and a missing subject', async () => {
    const jwt = new JwtUtils(config({ ISSUER: 'archinest' }));
    const expired = await jwt.createToken('u', {
      type: 'access',
      expiresInSeconds: 60,
      claims: { exp: Math.floor(Date.now() / 1000) - 60 },
    });
    const valid = await jwt.createAccessToken('u');
    const foreign = await new JwtUtils(config({ ISSUER: 'archinest' }, 'z'.repeat(40))).createAccessToken('u');
    const otherIssuer = await new JwtUtils(config({ ISSUER: 'someone' })).createAccessToken('u');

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

  it('writes the audience, the token version and a unique id', async () => {
    const jwt = new JwtUtils(config());

    const first = await jwt.verifyAccessToken(await jwt.createAccessToken('u'));
    const second = await jwt.verifyAccessToken(await jwt.createAccessToken('u'));

    expect(first).toMatchObject({ aud: 'your-app-audience', iss: 'your-app-name', token_version: 1 });
    expect(first.nbf).toBe(first.iat);
    expect(first.jti).not.toBe(second.jti);
  });

  it('leaves the id out when it is disabled and requires it when it is enabled', async () => {
    const without = new JwtUtils(config({ ENABLE_JTI_CLAIM: false }));
    const token = await without.createAccessToken('u');

    await expect(without.verifyAccessToken(token)).resolves.not.toHaveProperty('jti');
    await expect(new JwtUtils(config()).verifyAccessToken(token)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('refuses a token that lacks a required claim or was issued in the future', async () => {
    const jwt = new JwtUtils(config({ ENABLE_JTI_CLAIM: false }));
    const key = new TextEncoder().encode('k'.repeat(40));
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: 'u',
      type: 'access',
      token_version: 1,
      iss: 'your-app-name',
      aud: 'your-app-audience',
      iat: now,
      nbf: now,
      exp: now + 60,
    };
    const sign = (payload: Record<string, unknown>) => new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).sign(key);

    await expect(jwt.decodeToken(await sign(claims))).resolves.toMatchObject({ sub: 'u' });
    for (const claim of Object.keys(claims)) {
      const incomplete: Record<string, unknown> = { ...claims };
      delete incomplete[claim];
      await expect(jwt.decodeToken(await sign(incomplete)), claim).rejects.toBeInstanceOf(InvalidTokenError);
    }
    await expect(jwt.decodeToken(await sign({ ...claims, iat: now + 30 }))).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it.each(['sub', 'type', 'token_version', 'iss', 'aud', 'jti'])('refuses additional claims that redefine %s', async (claim) => {
    const jwt = new JwtUtils(config());

    await expect(jwt.createAccessToken('u', { [claim]: 'x' })).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it('asks for a key as long as the hash of the algorithm', async () => {
    const short = new JwtUtils(config({ ALGORITHM: 'HS512' }));

    await expect(short.createAccessToken('u')).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(short.decodeToken('a.b.c')).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it.each([
    ['RS256', () => generateKeyPairSync('rsa', { modulusLength: 2048 })],
    ['PS384', () => generateKeyPairSync('rsa', { modulusLength: 2048 })],
    ['ES256', () => generateKeyPairSync('ec', { namedCurve: 'P-256' })],
  ])('signs with a PEM private key and %s', async (algorithm, generate) => {
    const pem = generate().privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const jwt = new JwtUtils(config({ ALGORITHM: algorithm }, pem.replaceAll('\n', '\\n')));

    const token = await jwt.createAccessToken('u');

    await expect(jwt.verifyAccessToken(token)).resolves.toMatchObject({ sub: 'u' });
    const other = generate().privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    await expect(new JwtUtils(config({ ALGORITHM: algorithm }, other)).verifyAccessToken(token)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('verifies with the public key alone', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const token = await new JwtUtils(
      config({ ALGORITHM: 'RS256' }, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
    ).createAccessToken('u');
    const verifier = new JwtUtils(config({ ALGORITHM: 'RS256' }, publicKey.export({ type: 'spki', format: 'pem' }).toString()));

    await expect(verifier.verifyAccessToken(token)).resolves.toMatchObject({ sub: 'u' });
    await expect(verifier.createAccessToken('u')).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it('refuses a key that is not PEM and the none algorithm', async () => {
    await expect(new JwtUtils(config({ ALGORITHM: 'RS256' })).createAccessToken('u')).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(new JwtUtils(config({ ALGORITHM: 'none' })).createAccessToken('u')).rejects.toBeInstanceOf(InvalidArgumentError);
  });
});

describe('JwtUtils without a config', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('reads AUTH from the global configuration', async () => {
    BaseConfig.setGlobal(BaseConfig.load({ env: { APP_NAME: 'orders', AUTH__SECRET_KEY: 'k'.repeat(32) } }));
    const jwt = new JwtUtils();

    await expect(jwt.verifyAccessToken(await jwt.createAccessToken('u'))).resolves.toMatchObject({ iss: 'orders' });
  });
});
