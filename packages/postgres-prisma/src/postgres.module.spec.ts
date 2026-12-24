import { Inject, Injectable } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BaseConfig,
  ConfigModule,
  PostgresTransactional,
  TransactionRunner,
  getTransactionRunnerToken,
} from '@archinest/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterEach, describe, expect, it } from 'vitest';
import { PostgresAdapter } from './adapters/postgres.adapter.js';
import { PrismaService } from './adapters/prisma.service.js';
import { PostgresModule } from './postgres.module.js';
import { getPostgresAdapterToken, getPrismaServiceToken } from './ports/tokens.js';

class FakeClient {
  connected = false;

  constructor(readonly options: { adapter?: unknown; log?: string[] } = {}) {}

  $connect(): Promise<void> {
    this.connected = true;
    return Promise.resolve();
  }

  $disconnect(): Promise<void> {
    this.connected = false;
    return Promise.resolve();
  }

  $transaction(work: (client: FakeClient) => Promise<unknown>): Promise<unknown> {
    return work(this);
  }
}

@Injectable()
class Logic {
  constructor(
    readonly service: PrismaService,
    @Inject(getTransactionRunnerToken('postgres')) readonly postgres: TransactionRunner,
    readonly runner: TransactionRunner,
  ) {}

  @PostgresTransactional()
  create(): Promise<string> {
    return Promise.resolve('created');
  }
}

class AppConfig extends BaseConfig {}

function isolated(env: Record<string, string> = {}): AppConfig {
  return AppConfig.load({ env: { POSTGRES__HOST: 'db.test', POSTGRES__COUNT_THRESHOLD: '5', ...env } });
}

async function boot(module: DynamicModule, extra: (DynamicModule | Promise<DynamicModule>)[] = []) {
  const moduleRef = await Test.createTestingModule({ imports: [...extra, module], providers: [Logic] }).compile();
  return moduleRef.init();
}

describe('PostgresModule', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('builds a client class from the global config', async () => {
    BaseConfig.setGlobal(isolated({ POSTGRES__ECHO: 'true', POSTGRES__COUNT_CACHE__IS_ENABLED: 'true' }));

    const app = await boot(PostgresModule.forRoot({ client: FakeClient }));
    const service = app.get<PrismaService<FakeClient>>(PrismaService);

    expect(service.client).toBeInstanceOf(FakeClient);
    expect(service.client.options.adapter).toBeInstanceOf(PrismaPg);
    expect(service.client.options.log).toContain('query');
    expect(service.client.connected).toBe(true);
    expect(service.settings).toMatchObject({ countThreshold: 5, isolationLevel: 'REPEATABLE READ' });
    expect(service.settings.countCache).toBeDefined();
    expect(app.get(getTransactionRunnerToken('postgres'))).toBe(app.get(TransactionRunner));
    await expect(app.get(Logic).create()).resolves.toBe('created');
    await app.close();
    expect(service.client.connected).toBe(false);
  });

  it('reads the config registered by ConfigModule', async () => {
    const app = await boot(PostgresModule.forRoot({ client: FakeClient }), [
      ConfigModule.forRoot(isolated({ POSTGRES__COUNT_THRESHOLD: '9' })),
    ]);
    const { settings } = app.get(PrismaService);

    expect(settings.countThreshold).toBe(9);
    expect(settings.countCache).toBeUndefined();
    await app.close();
  });

  it('prefers the options over the config', async () => {
    const config = isolated().POSTGRES;

    const app = await boot(
      PostgresModule.forRoot({ client: FakeClient, config, isolationLevel: 'SERIALIZABLE', countThreshold: 1 }),
    );

    expect(app.get(PrismaService).settings).toMatchObject({ countThreshold: 1, isolationLevel: 'SERIALIZABLE' });
    await app.close();
  });

  it('takes a factory or a ready client', async () => {
    BaseConfig.setGlobal(isolated());
    const ready = new FakeClient();

    const built = await boot(PostgresModule.forRoot({ client: (adapter) => new FakeClient({ adapter }) }));
    expect(built.get<PrismaService<FakeClient>>(PrismaService).client.options.adapter).toBeInstanceOf(PrismaPg);
    await built.close();

    const given = await boot(PostgresModule.forRoot({ client: ready }));
    expect(given.get(PrismaService).client).toBe(ready);
    await given.close();
  });

  it('supports forRootAsync and a second named database', async () => {
    BaseConfig.setGlobal(isolated());

    const moduleRef = await Test.createTestingModule({
      imports: [
        PostgresModule.forRoot({ client: FakeClient }),
        PostgresModule.forRootAsync({ name: 'reports', useFactory: () => ({ client: FakeClient }) }),
      ],
    }).compile();

    expect(moduleRef.get(getPrismaServiceToken('reports'))).not.toBe(moduleRef.get(PrismaService));
    expect(moduleRef.get(getPostgresAdapterToken('reports'))).toBeInstanceOf(PostgresAdapter);
    expect(moduleRef.get(getTransactionRunnerToken('reports'))).not.toBe(moduleRef.get(TransactionRunner));
    await moduleRef.close();
  });

  it('needs no config for a ready client', async () => {
    const app = await boot(PostgresModule.forRoot({ client: new FakeClient() }));

    expect(app.get(PrismaService).settings).toMatchObject({ isolationLevel: 'REPEATABLE READ', countThreshold: 10_000 });
    await app.close();
  });

  it('fails with a clear error without a global config', async () => {
    await expect(boot(PostgresModule.forRoot({ client: FakeClient }))).rejects.toThrow(/BaseConfig.setGlobal/);
  });
});
