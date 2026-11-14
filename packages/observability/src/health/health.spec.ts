import 'reflect-metadata';
import { createServer } from 'node:net';
import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, afterEach } from 'vitest';
import { FunctionHealthIndicator, HealthIndicator, MemoryHealthIndicator, TcpHealthIndicator, healthIndicator } from './health-indicator.js';
import type { HealthIndicatorResult } from './health-indicator.js';
import { HealthModule } from './health.module.js';
import { HealthService } from './health.service.js';

@Injectable()
class DatabaseIndicator extends HealthIndicator {
  readonly name = 'database';
  static healthy = true;

  async check(): Promise<HealthIndicatorResult> {
    return { status: DatabaseIndicator.healthy ? 'up' : 'down', details: { pool: 4 } };
  }
}

class SlowIndicator extends HealthIndicator {
  readonly name = 'slow';

  check(): Promise<HealthIndicatorResult> {
    return new Promise(() => undefined);
  }
}

class ThrowingIndicator extends HealthIndicator {
  readonly name = 'throwing';

  check(): never {
    throw new TypeError('secret connection string leaked');
  }
}

async function serviceFor(options: Parameters<typeof HealthModule.register>[0]): Promise<HealthService> {
  const moduleRef = await Test.createTestingModule({ imports: [HealthModule.register(options)] }).compile();
  return moduleRef.get(HealthService);
}

afterEach(() => {
  DatabaseIndicator.healthy = true;
});

describe('HealthService', () => {
  it('reports up with per-indicator status, latency and details', async () => {
    const service = await serviceFor({ readiness: [DatabaseIndicator, healthIndicator('static', () => true)] });

    const report = await service.readiness();

    expect(report.status).toBe('up');
    expect(report.checks['database']).toMatchObject({ status: 'up', details: { pool: 4 } });
    expect(report.checks['database']?.latency_ms).toBeGreaterThanOrEqual(0);
    expect(report.checks['static']?.status).toBe('up');
  });

  it('is down as soon as one indicator is down', async () => {
    DatabaseIndicator.healthy = false;
    const service = await serviceFor({ readiness: [DatabaseIndicator, healthIndicator('ok', () => true)] });

    const report = await service.readiness();

    expect(report.status).toBe('down');
    expect(report.checks['ok']?.status).toBe('up');
  });

  it('keeps liveness separate from readiness and empty liveness is up', async () => {
    const service = await serviceFor({ readiness: [healthIndicator('db', () => false)] });

    expect(await service.liveness()).toEqual({ status: 'up', checks: {} });
    expect((await service.readiness()).status).toBe('down');
  });

  it('turns timeouts and throws into down without leaking messages by default', async () => {
    const service = await serviceFor({ readiness: [SlowIndicator, ThrowingIndicator], timeoutMs: 20 });

    const report = await service.readiness();

    expect(report.status).toBe('down');
    expect(report.checks['slow']).toMatchObject({ status: 'down', error: 'IndicatorTimeoutError' });
    expect(report.checks['throwing']).toMatchObject({ status: 'down', error: 'TypeError' });
    expect(JSON.stringify(report)).not.toContain('secret');
  });

  it('exposes error messages when asked to', async () => {
    const service = await serviceFor({ readiness: [ThrowingIndicator, SlowIndicator], timeoutMs: 20, exposeErrors: true });

    const report = await service.readiness();

    expect(report.checks['throwing']?.error).toBe('secret connection string leaked');
    expect(report.checks['slow']?.error).toContain('exceeded 20ms');
  });

  it('runs indicators in parallel', async () => {
    const delay = (name: string) =>
      healthIndicator(name, () => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 80)));
    const service = await serviceFor({ readiness: [delay('a'), delay('b'), delay('c')] });

    const started = Date.now();
    await service.readiness();

    expect(Date.now() - started).toBeLessThan(200);
  });

  it('resolves class indicators with dependencies from imported modules and shares one instance across probes', async () => {
    const created: HealthIndicator[] = [];

    @Injectable()
    class Pool {
      size = 3;
    }

    @Module({ providers: [Pool], exports: [Pool] })
    class PoolModule {}

    @Injectable()
    class PoolIndicator extends HealthIndicator {
      readonly name = 'pool';
      constructor(private readonly pool: Pool) {
        super();
        created.push(this);
      }

      check(): HealthIndicatorResult {
        return { status: 'up', details: { size: this.pool.size } };
      }
    }

    const service = await serviceFor({ imports: [PoolModule], liveness: [PoolIndicator], readiness: [PoolIndicator] });

    expect((await service.liveness()).checks['pool']?.details).toEqual({ size: 3 });
    expect((await service.readiness()).checks['pool']?.status).toBe('up');
    expect(created).toHaveLength(1);
  });
});

describe('built-in indicators', () => {
  it('FunctionHealthIndicator accepts booleans, void and full results', async () => {
    expect(await new FunctionHealthIndicator('a', () => true).check()).toEqual({ status: 'up' });
    expect(await new FunctionHealthIndicator('a', () => false).check()).toEqual({ status: 'down' });
    expect(await new FunctionHealthIndicator('a', () => undefined).check()).toEqual({ status: 'up' });
    expect(await new FunctionHealthIndicator('a', async () => ({ status: 'down', details: { why: 'x' } })).check()).toEqual({
      status: 'down',
      details: { why: 'x' },
    });
  });

  it('MemoryHealthIndicator compares heap against the limit', () => {
    expect(new MemoryHealthIndicator(Number.MAX_SAFE_INTEGER).check().status).toBe('up');
    const tight = new MemoryHealthIndicator(1, 'heap').check();
    expect(tight.status).toBe('down');
    expect(tight.details).toMatchObject({ max_heap_bytes: 1 });
  });

  it('TcpHealthIndicator connects to listening and refuses closed ports', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    expect((await new TcpHealthIndicator('tcp', '127.0.0.1', port).check()).status).toBe('up');
    await new Promise((resolve) => server.close(resolve));
    const closed = await new TcpHealthIndicator('tcp', '127.0.0.1', port).check();
    expect(closed.status).toBe('down');
    expect(closed.details).toMatchObject({ reason: expect.any(String) });
  });
});
