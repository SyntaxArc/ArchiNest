import { SpanStatusCode } from '@opentelemetry/api';
import { InMemoryTelemetry } from '@archinest/observability/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import { AppHarness } from './support/app-harness.js';

const MISSING = '6f1b0d2e-3c4a-4b5d-8e9f-0a1b2c3d4e5f';

const telemetry = new InMemoryTelemetry({ SERVICE_NAME: 'archinest-starter-test' });
let harness: AppHarness;
let token: string;

beforeAll(async () => {
  telemetry.start();
  harness = await AppHarness.start();
  token = await harness.bearer({ sub: 'observer-1', realmRoles: ['user'] });
});

afterAll(async () => {
  await harness.stop();
  await telemetry.stop();
});

describe(`Feature: observability [${selectPersistenceDriver()}]`, () => {
  it('echoes a well formed request id and generates one otherwise', async () => {
    const supplied = await harness.http.get('/health/live').set('x-request-id', 'trace-me-123');
    const generated = await harness.http.get('/health/live');

    expect(supplied.headers['x-request-id']).toBe('trace-me-123');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('opens a handler span per request and leaves handled client errors unmarked', async () => {
    telemetry.reset();

    const response = await harness.http.get(`/v1/users/${MISSING}`).set('authorization', token);

    const span = telemetry.spanNamed('UserV1Controller.get');
    expect(response.status).toBe(404);
    expect(span).toBeDefined();
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    expect(span?.attributes['error.type']).toBe('USER_NOT_FOUND');
  });

  it('records request duration with the route template', async () => {
    await harness.http.get(`/v1/users/${MISSING}`).set('authorization', token);

    const duration = await telemetry.metric('app.http.server.request.duration');

    const routes = (duration?.dataPoints ?? []).map((point) => point.attributes['http.route']);
    expect(routes).toContain('/v1/users/:uuid');
  });
});
