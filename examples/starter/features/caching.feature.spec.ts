import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppHarness } from './support/app-harness.js';
import { driver } from './support/driver.js';
import type { ScenarioContext } from './support/scenario-context.js';

const registration = { email: 'ada@example.com', username: 'ada_l', password: 'correct horse battery' };
const KEY_PATTERN = 'archinest:user*';

let harness: AppHarness;
let scenario: ScenarioContext;
let reader: string;
let admin: string;

beforeAll(async () => {
  harness = await AppHarness.start();
  reader = await harness.bearer({ sub: 'c4e8f7a0-91d2-4b6a-b3f5-6a7d8e9c0b11', realmRoles: ['user'] });
  admin = await harness.bearer({ sub: 'a2b6d1f4-55c0-4f3e-8d2a-3c9e7b1f6a01', realmRoles: ['admin'] });
});

afterAll(async () => {
  await harness.stop();
});

beforeEach(() => {
  scenario = harness.newScenario();
});

afterEach(async () => {
  await scenario.cleanup();
});

async function register(): Promise<string> {
  const response = await harness.http.post('/v1/users').set('authorization', reader).send(registration);
  return String(response.body.uuid);
}

describe(`Feature: user read cache [${driver}]`, () => {
  it('stores nothing on registration and fills the cache on the first read', async () => {
    const uuid = await register();
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(0);

    const response = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    expect(response.status).toBe(200);
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(1);
  });

  it('expires the entry after the configured time to live', async () => {
    const uuid = await register();
    await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    const [key] = await harness.redis.keys.keys(KEY_PATTERN);
    const ttl = await harness.redis.keys.ttl(key as string);

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(66);
  });

  it('serves repeated reads from the cache without touching the database', async () => {
    const uuid = await register();
    const first = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    await scenario.query("UPDATE users SET email = 'changed@example.com' WHERE uuid = $1", [uuid]);
    const second = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    expect(second.body).toEqual(first.body);
    expect(second.body.email).toBe('ada@example.com');
  });

  it('returns the same body from the cache as from the database', async () => {
    const uuid = await register();

    const fromDatabase = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);
    const fromCache = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    expect(Object.keys(fromCache.body).sort()).toEqual(['createdAt', 'email', 'username', 'uuid']);
    expect(fromCache.body).toEqual(fromDatabase.body);
  });

  it('evicts the entry when the user is deleted', async () => {
    const uuid = await register();
    await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(1);

    const removal = await harness.http.delete(`/v1/users/${uuid}`).set('authorization', admin);
    const afterwards = await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    expect(removal.status).toBe(204);
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(0);
    expect(afterwards.status).toBe(404);
  });

  it('does not cache a lookup of an unknown user', async () => {
    const response = await harness.http
      .get('/v1/users/6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f')
      .set('authorization', reader);

    expect(response.status).toBe(404);
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(0);
  });

  it('keeps the cached user when a forbidden delete is refused', async () => {
    const uuid = await register();
    await harness.http.get(`/v1/users/${uuid}`).set('authorization', reader);

    const refused = await harness.http.delete(`/v1/users/${uuid}`).set('authorization', reader);

    expect(refused.status).toBe(403);
    expect(await harness.redis.keys.keys(KEY_PATTERN)).toHaveLength(1);
  });
});
