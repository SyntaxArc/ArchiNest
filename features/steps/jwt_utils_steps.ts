import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import { AuthConfigSection, InvalidArgumentError, InvalidTokenError, JwtUtils } from '@archinest/core';
import type { JwtTokenType } from '@archinest/core';
import type { JWTPayload } from 'jose';
import { captureError, configIssues } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

const SECRET = 'jwt-feature-secret-key-with-more-than-32-chars';

function now(): number {
  return Math.floor(Date.now() / 1000);
}

function expiredAgo(world: ScenarioContext, seconds: number): Promise<string> {
  return jwt(world).createToken(userId(world), { type: 'access', expiresInSeconds: 60, claims: { exp: now() - seconds } });
}

function config(world: ScenarioContext): AuthConfigSection {
  if (!world.has('jwt-config')) {
    const created = new AuthConfigSection();
    created.SECRET_KEY = SECRET;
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
  config(this).JWT.ISSUER = issuer;
});

Given('a valid access token', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createAccessToken(userId(this)));
});

Given('a valid refresh token', async function (this: ScenarioContext) {
  this.store('token', await jwt(this).createRefreshToken(userId(this)));
});

Given('an expired access token', async function (this: ScenarioContext) {
  this.store('token', await expiredAgo(this, 30));
});

Given('an access token that expired {int} seconds ago', async function (this: ScenarioContext, seconds: number) {
  this.store('token', await expiredAgo(this, seconds));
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
  const other = new AuthConfigSection();
  other.SECRET_KEY = config(this).SECRET_KEY;
  other.JWT.ISSUER = issuer;
  this.store('token', await new JwtUtils(other).createAccessToken(userId(this)));
});

Given('a token created with an expiry of {int} seconds', async function (this: ScenarioContext, seconds: number) {
  this.store('token', await jwt(this).createToken(userId(this), { type: 'access', expiresInSeconds: seconds }));
});

Given(
  'the access token lifetime is {int} seconds and the refresh token lifetime is {int} seconds',
  function (this: ScenarioContext, access: number, refresh: number) {
    config(this).JWT.ACCESS_TOKEN_EXPIRES_IN = access;
    config(this).JWT.REFRESH_TOKEN_EXPIRES_IN = refresh;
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

When('an access token is created with the additional claim {string}', async function (this: ScenarioContext, claim: string) {
  await run(this, () => jwt(this).createAccessToken(userId(this), { [claim]: 'forged' }));
});

When('an access token is created with the signing algorithm {string}', async function (this: ScenarioContext, algorithm: string) {
  config(this).JWT.ALGORITHM = algorithm;
  await run(this, () => jwt(this).createAccessToken(userId(this)));
});

When(
  'an access token is created with a {int} byte signing key and the algorithm {string}',
  async function (this: ScenarioContext, length: number, algorithm: string) {
    config(this).SECRET_KEY = 'k'.repeat(length);
    config(this).JWT.ALGORITHM = algorithm;
    await run(this, () => jwt(this).createAccessToken(userId(this)));
  },
);

When('an access token is signed with a private key and the algorithm {string}', async function (this: ScenarioContext, algorithm: string) {
  const { privateKey, publicKey } = algorithm.startsWith('ES')
    ? generateKeyPairSync('ec', { namedCurve: 'P-256' })
    : generateKeyPairSync('rsa', { modulusLength: 2048 });
  config(this).JWT.ALGORITHM = algorithm;
  config(this).SECRET_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  this.store('token', await jwt(this).createAccessToken(userId(this)));
  config(this).SECRET_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();
});

When('the token is decoded with a {int} byte signing key', async function (this: ScenarioContext, length: number) {
  config(this).SECRET_KEY = 'k'.repeat(length);
  await run(this, () => jwt(this).decodeToken(this.require<string>('token')));
});

When('the token is decoded with a leeway of {int} seconds', async function (this: ScenarioContext, leeway: number) {
  config(this).JWT.LEEWAY = leeway;
  const payload = await run(this, () => jwt(this).decodeToken(this.require<string>('token')));
  if (payload !== undefined) this.store('payload', payload);
});

When('the token is decoded requiring an empty token type', async function (this: ScenarioContext) {
  await run(this, () => jwt(this).decodeToken(this.require<string>('token'), '' as JwtTokenType));
});

When('the token is decoded after the configured token version changes', async function (this: ScenarioContext) {
  config(this).JWT.TOKEN_VERSION += 1;
  await run(this, () => jwt(this).decodeToken(this.require<string>('token')));
});

When('the token is decoded after the configured audience changes', async function (this: ScenarioContext) {
  config(this).JWT.AUDIENCE = 'another-audience';
  await run(this, () => jwt(this).decodeToken(this.require<string>('token')));
});

When('a token is created from empty data', async function (this: ScenarioContext) {
  await run(this, () => jwt(this).createToken('', { type: 'access', expiresInSeconds: 60 }));
});

When('a token is created from a {word} expiry', async function (this: ScenarioContext, kind: string) {
  const expiresInSeconds = kind === 'zero' ? 0 : -10;
  await run(this, () => jwt(this).createToken(userId(this), { type: 'access', expiresInSeconds }));
});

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
  other.SECRET_KEY = 'a-completely-different-signing-key-of-sufficient-length';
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
    malformed: { sub: 'not-a-uuid' },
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
  config(this).SECRET_KEY = '';
  await run(this, () => Promise.resolve(jwt(this)));
});

When('an authentication setting {string} is set to {string}', function (this: ScenarioContext, field: string, value: string) {
  this.store('config-issues', configIssues({ [`AUTH__${field}`]: value }));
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

Then('a token claims error should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof InvalidArgumentError, 'expected an InvalidArgumentError');
});

Then('no token error is raised', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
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
