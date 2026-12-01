import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import { AppHarness } from './support/app-harness.js';

let harness: AppHarness;

beforeAll(async () => {
  harness = await AppHarness.start();
});

afterAll(async () => {
  await harness.stop();
});

describe(`Feature: health probes [${selectPersistenceDriver()}]`, () => {
  it('answers liveness without a token', async () => {
    const response = await harness.http.get('/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'up', checks: {} });
  });

  it('reports the database and redis as up on readiness without a token', async () => {
    const response = await harness.http.get('/health/ready');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('up');
    expect(Object.keys(response.body.checks).sort()).toEqual(['database', 'redis']);
    expect(response.body.checks.database).toMatchObject({ status: 'up', details: { driver: selectPersistenceDriver() } });
    expect(response.body.checks.redis).toMatchObject({ status: 'up', details: { mode: 'STANDALONE' } });
  });

  it('keeps business endpoints closed while probes are open', async () => {
    expect((await harness.http.get('/v1/users/6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f')).status).toBe(401);
  });

  it('answers 503 on readiness when redis goes away, and stays live', async () => {
    await harness.stopCache();

    const ready = await harness.http.get('/health/ready');
    const live = await harness.http.get('/health/live');

    expect(ready.status).toBe(503);
    expect(ready.body.status).toBe('down');
    expect(ready.body.checks.redis.status).toBe('down');
    expect(ready.body.checks.database.status).toBe('up');
    expect(live.status).toBe(200);
  });

  it('answers 503 on readiness when the database goes away', async () => {
    await harness.stopDatabase();

    const ready = await harness.http.get('/health/ready');

    expect(ready.status).toBe(503);
    expect(ready.body.checks.database.status).toBe('down');
    expect(JSON.stringify(ready.body)).not.toMatch(/ECONNREFUSED|password|postgres:\/\//i);
  });
});
