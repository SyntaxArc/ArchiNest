import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo, Server } from 'node:net';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Given, Then, When } from '@cucumber/cucumber';
import { HealthModule, HealthService, MemoryHealthIndicator, TcpHealthIndicator, healthIndicator } from '@archinest/observability';
import type { HealthIndicator, HealthReport } from '@archinest/observability';
import { listen, request } from '../support/otel-nest-app.js';
import type { HttpResult } from '../support/otel-nest-app.js';
import { sleep } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

type Probe = 'up' | 'down' | 'false' | 'void' | 'throwing' | 'slow';
type Group = 'liveness' | 'readiness';

function probeFor(behaviour: Probe): () => unknown {
  switch (behaviour) {
    case 'up':
      return () => ({ status: 'up', details: { answered: 1 } });
    case 'down':
      return () => ({ status: 'down' });
    case 'false':
      return () => false;
    case 'void':
      return () => undefined;
    case 'throwing':
      return () => {
        throw new TypeError('connection refused');
      };
    case 'slow':
      return async () => {
        await sleep(400);
        return true;
      };
  }
}

function indicators(world: ScenarioContext, group: Group): HealthIndicator[] {
  const key = `health-${group}`;
  if (!world.has(key)) world.store(key, []);
  return world.require<HealthIndicator[]>(key);
}

function report(world: ScenarioContext): HealthReport {
  return world.require<HealthReport>('health-report');
}

interface Listener {
  port: number;
  close(): Promise<void>;
}

function listening(world: ScenarioContext): Promise<Listener> {
  const server: Server = createServer();
  const close = (): Promise<void> => (server.listening ? new Promise<void>((resolve) => server.close(() => resolve())) : Promise.resolve());
  world.onCleanup(close);
  return new Promise((resolve) => {
    server.listen(0, 'localhost', () => resolve({ port: (server.address() as AddressInfo).port, close }));
  });
}

Given('a {word} indicator {string} that is {word}', function (this: ScenarioContext, group: Group, name: string, behaviour: Probe) {
  indicators(this, group).push(healthIndicator(name, probeFor(behaviour) as never));
});

Given('a readiness memory indicator limited to {int} bytes', function (this: ScenarioContext, limit: number) {
  indicators(this, 'readiness').push(new MemoryHealthIndicator(limit));
});

Given('a readiness TCP indicator {string} for a listening local port', async function (this: ScenarioContext, name: string) {
  indicators(this, 'readiness').push(new TcpHealthIndicator(name, 'localhost', (await listening(this)).port));
});

Given('a readiness TCP indicator {string} for a closed local port', async function (this: ScenarioContext, name: string) {
  const listener = await listening(this);
  await listener.close();
  indicators(this, 'readiness').push(new TcpHealthIndicator(name, 'localhost', listener.port));
});

Given('a Nest application exposing health endpoints', async function (this: ScenarioContext) {
  @Module({
    imports: [
      HealthModule.register({
        liveness: [healthIndicator('process', () => true)],
        readiness: [healthIndicator('database', () => true), healthIndicator('cache', () => false)],
      }),
    ],
  })
  class HealthApp {}
  const moduleRef = await Test.createTestingModule({ imports: [HealthApp] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await listen(this, app);
});

Given('a Nest application with the health path {string}, liveness {string} and readiness {string}', async function (this: ScenarioContext, path: string, live: string, ready: string) {
  @Module({
    imports: [HealthModule.register({ path, livenessPath: live, readinessPath: ready, readiness: [healthIndicator('database', () => true)] })],
  })
  class CustomHealthApp {}
  const moduleRef = await Test.createTestingModule({ imports: [CustomHealthApp] }).compile();
  await listen(this, moduleRef.createNestApplication({ logger: false }));
});

When('I run the {word} checks with a timeout of {int} ms and exposed errors {word}', async function (this: ScenarioContext, group: Group, timeoutMs: number, expose: string) {
  const service = new HealthService({
    liveness: indicators(this, 'liveness'),
    readiness: indicators(this, 'readiness'),
    timeoutMs,
    exposeErrors: expose === 'true',
  });
  this.store('health-report', await (group === 'liveness' ? service.liveness() : service.readiness()));
});

When('I request the health path {string}', async function (this: ScenarioContext, path: string) {
  await request(this, path);
});

Then('the health status should be {word}', function (this: ScenarioContext, status: string) {
  assert.equal(report(this).status, status);
});

Then('the check {string} should be {word}', function (this: ScenarioContext, name: string, status: string) {
  assert.equal(report(this).checks[name]?.status, status);
});

Then('the check {string} should report the error {string}', function (this: ScenarioContext, name: string, error: string) {
  assert.equal(report(this).checks[name]?.error, error);
});

Then('the check {string} should have a latency and the detail {string} equal to {int}', function (this: ScenarioContext, name: string, detail: string, value: number) {
  const check = report(this).checks[name];
  assert.ok(check !== undefined && check.latency_ms >= 0);
  assert.equal(check.details?.[detail], value);
});

Then('the check {string} should have the detail {string} equal to {string}', function (this: ScenarioContext, name: string, detail: string, value: string) {
  assert.equal(String(report(this).checks[name]?.details?.[detail]), value);
});

Then('the check {string} should have a failure reason', function (this: ScenarioContext, name: string) {
  const reason = report(this).checks[name]?.details?.['reason'];
  assert.ok(typeof reason === 'string' && reason !== '');
});

Then('the check {string} should have memory details', function (this: ScenarioContext, name: string) {
  const details = report(this).checks[name]?.details;
  assert.ok(typeof details?.['heap_used_bytes'] === 'number' && typeof details['rss_bytes'] === 'number');
});

Then('the health response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<HttpResult>('http-result').status, status);
});

Then('the health response should list the check {string} as {word}', function (this: ScenarioContext, name: string, status: string) {
  const body = this.require<HttpResult>('http-result').body as { status: string; checks?: Record<string, { status: string }> };
  const checks = body.checks ?? ((body as unknown as { message?: HealthReport }).message?.checks ?? {});
  assert.equal((checks as Record<string, { status: string }>)[name]?.status, status);
});
