import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import { AuthConfigSection, InvalidTokenError, JwtUtils } from '@archinest/core';
import type { JwtTokenType } from '@archinest/core';
import { SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

const SECRET = 'jwt-feature-secret-key-with-more-than-32-chars';

function config(world: ScenarioContext): AuthConfigSection {
  if (!world.has('jwt-config')) {
    const created = new AuthConfigSection();
    created.JWT_SECRET_KEY = SECRET;
    world.store('jwt-config', created);
  }
  return world.require<AuthConfigSection>('jwt-config');
}

function jwt(world: ScenarioContext): JwtUtils {
  return new JwtUtils(config(world));
}

function userId(world: ScenarioContext): string {
  return world.require<string>('user-uuid');
}

async function run(world: ScenarioContext, action: () => Promise<unknown>): Promise<unknown> {
  const outcome: { value?: unknown } = {};
  const error = await captureError(async () => {
    outcome.value = await action();
  });
  world.store('error', error);
  return outcome.value;
}

function base64Url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

Given('a valid user UUID', function (this: ScenarioContext) {
  this.store('user-uuid', randomUUID());
});

Given('an issuer {string} is configured', function (this: ScenarioContext, issuer: string) {
  config(this).JWT_ISSUER = issuer;
});

Given('a valid access token', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createAccessToken(userId(this)));
});

Given('a valid refresh token', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createRefreshToken(userId(this)));
});

Given('an expired access token', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createToken(userId(this), { type: 'access', expiresInSeconds: -30 }));
});

Given('an invalid token', function (this: ScenarioContext) {
  this.store('token', 'not.a.token');
});

Given('the token payload is tampered with', function (this: ScenarioContext) {
  const [header, , signature] = this.require<string>('token').split('.');
  this.store('token', `${header}.${base64Url({ sub: 'attacker', type: 'access' })}.${signature}`);
});

Given('an unsigned token using the none algorithm', function (this: ScenarioContext) {
  const exp = Math.floor(Date.now() / 1000) + 300;
  this.store('token', `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url({ sub: userId(this), type: 'access', exp })}.`);
});

Given('a valid access token issued by {string}', async function (this: ScenarioContext, issuer: string) {
  const token = await new SignJWT({ type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId(this))
    .setIssuer(issuer)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(SECRET));
  this.store('token', token);
});

Given('a token created with an expiry of {int} seconds', async function (this: ScenarioContext, seconds: number) {
  this.store('token', await jwt(this).createToken(userId(this), { type: 'access', expiresInSeconds: seconds }));
});

Given(
  'the access token lifetime is {int} seconds and the refresh token lifetime is {int} seconds',
  function (this: ScenarioContext, access: number, refresh: number) {
    config(this).ACCESS_TOKEN_EXPIRES_IN_SECONDS = access;
    config(this).REFRESH_TOKEN_EXPIRES_IN_SECONDS = refresh;
  },
);

When('an access token is created', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createAccessToken(userId(this)));
});

When('a refresh token is created', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createRefreshToken(userId(this)));
});

When(
  'an access token is created with the additional claim {string} set to {string}',
  async function (this: ScenarioContext, claim: string, value: string) {
    const token = await jwt(this).createAccessToken(userId(this), { [claim]: value });
    this.store('token', token);
    this.store('payload', await jwt(this).decodeToken(token));
  },
);

When('an access token and a refresh token are created', async function (this: ScenarioContext) {
  const utils = jwt(this);
  this.store('access-payload', await utils.decodeToken(await utils.createAccessToken(userId(this))));
  this.store('refresh-payload', await utils.decodeToken(await utils.createRefreshToken(userId(this))));
});

When('the token is decoded', async function (this: ScenarioContext) {
  const payload = await run(this, () => jwt(this).decodeToken(this.require<string>('token')));
  if (payload !== undefined) this.store('payload', payload);
});

When('the token is decoded with a different signing key', async function (this: ScenarioContext) {
  const other = new AuthConfigSection();
  other.JWT_SECRET_KEY = 'a-completely-different-signing-key-of-sufficient-length';
  await run(this, () => new JwtUtils(other).decodeToken(this.require<string>('token')));
});

When('the token is verified as a {word} token', async function (this: ScenarioContext, required: JwtTokenType) {
  const token = this.require<string>('token');
  await run(this, () => (required === 'access' ? jwt(this).verifyAccessToken(token) : jwt(this).verifyRefreshToken(token)));
});

When('the user UUID is extracted from {word} {word} subject', function (this: ScenarioContext, _article: string, kind: string) {
  const subjects: Record<string, JWTPayload> = {
    valid: { sub: userId(this) },
    missing: {},
    empty: { sub: '' },
    numeric: { sub: 12345 } as unknown as JWTPayload,
  };
  const payload = subjects[kind] ?? {};
  this.store('error', undefined);
  try {
    this.store('extracted', jwt(this).extractUserUuid(payload));
  } catch (error) {
    this.store('error', error);
  }
});

When('the token expiry is read', async function (this: ScenarioContext) {
  const expiry = await run(this, () => jwt(this).getTokenExpiry(this.require<string>('token')));
  if (expiry !== undefined) this.store('expiry', expiry);
});

When('JWT utilities are built without a signing key', async function (this: ScenarioContext) {
  config(this).JWT_SECRET_KEY = '';
  await run(this, () => Promise.resolve(jwt(this)));
});

When('an authentication setting {string} is set to {string}', function (this: ScenarioContext, field: string, value: string) {
  const target = new AuthConfigSection() as unknown as Record<string, unknown>;
  target[field] = typeof target[field] === 'number' ? Number(value) : value;
  this.store('config-issues', (target as unknown as AuthConfigSection).validate());
});

Then('a JWT token should be returned', function (this: ScenarioContext) {
  assert.equal(this.require<string>('token').split('.').length, 3);
});

Then('the decoded payload should be valid', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  const payload = this.require<JWTPayload>('payload');
  assert.equal(payload.sub, userId(this));
  assert.ok(typeof payload.exp === 'number');
});

Then('a TokenExpiredError should be raised', function (this: ScenarioContext) {
  assert.equal((this.get('error') as Error | undefined)?.constructor.name, 'TokenExpiredError');
});

Then('an InvalidTokenError should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidTokenError, 'expected an InvalidTokenError');
});

Then('the decoded {string} claim should keep its issued value', function (this: ScenarioContext, claim: string) {
  const expected: Record<string, unknown> = { sub: userId(this), type: 'access', iss: 'archinest-tests' };
  assert.equal(this.require<JWTPayload>('payload')[claim], expected[claim]);
});

Then('the decoded payload should contain the claim {string} with value {string}', function (this: ScenarioContext, claim: string, value: string) {
  assert.equal(this.require<JWTPayload>('payload')[claim], value);
});

Then('the decoded payload should be issued by {string}', function (this: ScenarioContext, issuer: string) {
  assert.equal(this.require<JWTPayload>('payload').iss, issuer);
});

Then('the JWT verification should {word}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  if (outcome === 'succeed') assert.equal(error, undefined);
  else assert.ok(error instanceof InvalidTokenError);
});

Then('the extraction should {word}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  if (outcome === 'succeed') {
    assert.equal(error, undefined);
    assert.equal(this.require<string>('extracted'), userId(this));
  } else {
    assert.ok(error instanceof InvalidTokenError);
  }
});

Then('the expiry should match the expiry claim', async function (this: ScenarioContext) {
  const payload = await jwt(this).decodeToken(this.require<string>('token'));
  assert.equal(this.require<Date>('expiry').getTime(), (payload.exp as number) * 1000);
});

Then('the token should be {word}', function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  if (outcome === 'accepted') assert.equal(error, undefined);
  else assert.equal((error as Error | undefined)?.constructor.name, 'TokenExpiredError');
});

Then(
  'the access token should live about {int} seconds and the refresh token about {int} seconds',
  function (this: ScenarioContext, access: number, refresh: number) {
    const issued = (key: string): number => {
      const payload = this.require<JWTPayload>(key);
      return (payload.exp as number) - (payload.iat as number);
    };
    assert.ok(Math.abs(issued('access-payload') - access) <= 1);
    assert.ok(Math.abs(issued('refresh-payload') - refresh) <= 1);
  },
);
