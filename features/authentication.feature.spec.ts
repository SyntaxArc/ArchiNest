import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import { AppHarness } from './support/app-harness.js';

const credentials = { username: 'grace', password: 'correct horse battery' };

let harness: AppHarness;
let grace: string;

beforeAll(async () => {
  harness = await AppHarness.start();
  grace = await harness.keycloak.users.create({ username: credentials.username, enabled: true });
  await harness.keycloak.users.setPassword(grace, credentials.password);
});

afterAll(async () => {
  await harness.stop();
});

async function login(body: object = credentials): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await harness.http.post('/v1/auth/token').send(body);
  return { status: response.status, body: response.body as Record<string, unknown> };
}

describe(`Feature: authentication [${selectPersistenceDriver()}]`, () => {
  it('exchanges valid credentials for tokens without a bearer token', async () => {
    const { status, body } = await login();

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['accessToken', 'expiresIn', 'refreshToken', 'tokenType']);
    expect(body['tokenType']).toBe('Bearer');
  });

  it('accepts the issued access token on protected endpoints', async () => {
    const { body } = await login();

    const response = await harness.http
      .get('/v1/users/6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f')
      .set('authorization', `Bearer ${String(body['accessToken'])}`);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('rejects wrong credentials with 401', async () => {
    const { status, body } = await login({ ...credentials, password: 'wrong' });

    expect(status).toBe(401);
    expect(body).toMatchObject({ statusCode: 401, code: 'KEYCLOAK_INVALID_CREDENTIALS' });
  });

  it('rejects a login body with missing fields', async () => {
    expect((await login({ username: 'grace' })).status).toBe(400);
  });

  it('refreshes tokens and invalidates the used refresh token', async () => {
    const { body } = await login();

    const refreshed = await harness.http.post('/v1/auth/refresh').send({ refreshToken: body['refreshToken'] });
    const replay = await harness.http.post('/v1/auth/refresh').send({ refreshToken: body['refreshToken'] });

    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    expect(replay.status).toBe(401);
  });

  it('ends the session on logout', async () => {
    const { body } = await login();

    const logout = await harness.http.post('/v1/auth/logout').send({ refreshToken: body['refreshToken'] });
    const refresh = await harness.http.post('/v1/auth/refresh').send({ refreshToken: body['refreshToken'] });

    expect(logout.status).toBe(204);
    expect(refresh.status).toBe(401);
  });

  it('leaves protected endpoints closed without a token', async () => {
    const response = await harness.http.get('/v1/users/6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'KEYCLOAK_MISSING_TOKEN' });
  });
});
