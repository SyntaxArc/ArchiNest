import 'reflect-metadata';
import { PublicMetadata } from '@archinest/core';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { healthIndicator } from './health-indicator.js';
import { createHealthController } from './health.controller.js';
import { HealthModule } from './health.module.js';
import type { HealthModuleOptions } from './health.module.js';

let app: INestApplication | undefined;

async function start(options: HealthModuleOptions): Promise<string> {
  const moduleRef = await Test.createTestingModule({ imports: [HealthModule.register(options)] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  return `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('createHealthController', () => {
  it('serves /health/live and /health/ready by default', async () => {
    const base = await start({ readiness: [healthIndicator('db', () => true)] });

    expect((await fetch(`${base}/health/live`)).status).toBe(200);
    const ready = await fetch(`${base}/health/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ status: 'up', checks: { db: { status: 'up' } } });
  });

  it('marks its routes public unless told otherwise', () => {
    const reflector = new Reflector();

    expect(reflector.get(PublicMetadata, createHealthController())).toBe(true);
    expect(reflector.get(PublicMetadata, createHealthController({ isPublic: false }))).toBeUndefined();
  });

  it('supports custom paths', async () => {
    const base = await start({ path: 'internal/probes', livenessPath: 'alive', readinessPath: 'ok' });

    expect((await fetch(`${base}/internal/probes/alive`)).status).toBe(200);
    expect((await fetch(`${base}/internal/probes/ok`)).status).toBe(200);
    expect((await fetch(`${base}/health/live`)).status).toBe(404);
  });

  it('answers 503 with the failing report from readiness and from liveness', async () => {
    const base = await start({
      liveness: [healthIndicator('loop', () => false)],
      readiness: [healthIndicator('db', () => false)],
    });

    const ready = await fetch(`${base}/health/ready`);
    const live = await fetch(`${base}/health/live`);

    expect(ready.status).toBe(503);
    expect(await ready.json()).toMatchObject({ status: 'down', checks: { db: { status: 'down' } } });
    expect(live.status).toBe(503);
  });
});
