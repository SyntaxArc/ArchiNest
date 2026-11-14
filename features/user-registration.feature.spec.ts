import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import { AppHarness } from './support/app-harness.js';
import type { ScenarioContext } from './support/scenario-context.js';

const ACTOR = 'actor-42';
const USER_TOKEN = { sub: ACTOR, username: 'regular', realmRoles: ['user'] };
const ADMIN_TOKEN = { sub: 'admin-1', username: 'root', realmRoles: ['admin'] };
const registration = { email: 'ada@example.com', username: 'ada_l', password: 'correct horse battery' };

function driverName(): string {
  return selectPersistenceDriver();
}

let harness: AppHarness;
let scenario: ScenarioContext;

beforeAll(async () => {
  harness = await AppHarness.start();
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

async function registerUser(body: object = registration): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await harness.http
    .post('/v1/users')
    .set('authorization', await harness.bearer(USER_TOKEN))
    .send(body);
  return { status: response.status, body: response.body as Record<string, unknown> };
}

describe(`Feature: user registration [${driverName()}]`, () => {
  it('registers a user and never returns the password or its hash', async () => {
    const { status, body } = await registerUser();

    expect(status).toBe(201);
    expect(body).toMatchObject({ email: 'ada@example.com', username: 'ada_l' });
    expect(Object.keys(body).sort()).toEqual(['createdAt', 'email', 'username', 'uuid']);
  });

  it('stores a hash instead of the plain password', async () => {
    await registerUser();

    const [row] = await scenario.query<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(row?.password_hash.startsWith('scrypt$')).toBe(true);
    expect(row?.password_hash).not.toContain('correct horse battery');
  });

  it('reads a registered user back without sensitive fields', async () => {
    const created = scenario.set('created', (await registerUser()).body);

    const response = await harness.http
      .get(`/v1/users/${String(created['uuid'])}`)
      .set('authorization', await harness.bearer(USER_TOKEN));

    expect(response.status).toBe(200);
    expect(response.body).toEqual(created);
  });

  it('rejects a second registration with the same email', async () => {
    await registerUser();

    const second = await registerUser({ ...registration, username: 'other_name' });

    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      statusCode: 409,
      code: 'USER_ALREADY_EXISTS',
      message: 'User already exists',
      details: { email: 'ada@example.com' },
    });
  });

  it('rejects an invalid body with a validation error', async () => {
    const response = await registerUser({ ...registration, email: 'not-an-email' });

    expect(response.status).toBe(400);
  });

  it('rejects a body that tries to supply an actor id', async () => {
    const response = await registerUser({ ...registration, actorId: 'forged' });

    expect(response.status).toBe(400);
  });

  it('requires a bearer token', async () => {
    const response = await harness.http.post('/v1/users').send(registration);

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ statusCode: 401, code: 'KEYCLOAK_MISSING_TOKEN' });
  });

  it('rejects an expired token', async () => {
    const expired = await harness.bearer({ ...USER_TOKEN, expiresInSeconds: -60 });

    const response = await harness.http.post('/v1/users').set('authorization', expired).send(registration);

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'KEYCLOAK_TOKEN_EXPIRED' });
  });

  it('rejects a token that is not a bearer access token', async () => {
    const refresh = await harness.bearer({ ...USER_TOKEN, type: 'Refresh' });

    const response = await harness.http.post('/v1/users').set('authorization', refresh).send(registration);

    expect(response.status).toBe(401);
  });

  it('answers 404 with a stable code for an unknown user', async () => {
    const response = await harness.http
      .get('/v1/users/6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f')
      .set('authorization', await harness.bearer(USER_TOKEN));

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('registers exactly one of two concurrent identical registrations', async () => {
    const [first, second] = await Promise.all([registerUser(), registerUser()]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await scenario.query('SELECT 1 FROM users')).toHaveLength(1);
  });

  it('lets an admin delete a user, hides it, and keeps the email reserved', async () => {
    const created = (await registerUser()).body;
    const removal = await harness.http
      .delete(`/v1/users/${String(created['uuid'])}`)
      .set('authorization', await harness.bearer(ADMIN_TOKEN));

    const afterwards = await harness.http
      .get(`/v1/users/${String(created['uuid'])}`)
      .set('authorization', await harness.bearer(USER_TOKEN));
    const again = await registerUser();

    expect(removal.status).toBe(204);
    expect(afterwards.status).toBe(404);
    expect(again.status).toBe(409);
  });

  it('refuses deletion by a caller without the admin role and keeps the user', async () => {
    const created = (await registerUser()).body;

    const removal = await harness.http
      .delete(`/v1/users/${String(created['uuid'])}`)
      .set('authorization', await harness.bearer(USER_TOKEN));

    expect(removal.status).toBe(403);
    expect(removal.body).toMatchObject({ code: 'KEYCLOAK_INSUFFICIENT_PERMISSIONS' });
    expect(await scenario.query('SELECT 1 FROM users WHERE deleted_at IS NULL')).toHaveLength(1);
  });

  it('refuses deletion without a token', async () => {
    const created = (await registerUser()).body;

    const removal = await harness.http.delete(`/v1/users/${String(created['uuid'])}`);

    expect(removal.status).toBe(401);
  });
});

describe(`Feature: placing an order [${driverName()}]`, () => {
  it('places an order for an existing user and reports the owner email', async () => {
    const user = (await registerUser()).body;

    const response = await harness.http
      .post('/v1/orders')
      .set('authorization', await harness.bearer(USER_TOKEN))
      .send({ userUuid: user['uuid'], totalCents: 2500 });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      userUuid: user['uuid'],
      userEmail: 'ada@example.com',
      totalCents: 2500,
      status: 'PLACED',
    });
    const fetched = await harness.http
      .get(`/v1/orders/${String(response.body.uuid)}`)
      .set('authorization', await harness.bearer(USER_TOKEN));
    expect(fetched.body).toEqual(response.body);
  });

  it('refuses an order for an unknown user and stores nothing', async () => {
    const response = await harness.http
      .post('/v1/orders')
      .set('authorization', await harness.bearer(USER_TOKEN))
      .send({ userUuid: '6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f', totalCents: 100 });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'USER_NOT_FOUND' });
    expect(await scenario.query('SELECT 1 FROM orders')).toHaveLength(0);
  });

  it('rejects a non-positive total', async () => {
    const user = (await registerUser()).body;

    const response = await harness.http
      .post('/v1/orders')
      .set('authorization', await harness.bearer(USER_TOKEN))
      .send({ userUuid: user['uuid'], totalCents: 0 });

    expect(response.status).toBe(400);
  });

  it('requires a token to place an order', async () => {
    const response = await harness.http.post('/v1/orders').send({ userUuid: 'x', totalCents: 100 });

    expect(response.status).toBe(401);
  });
});
