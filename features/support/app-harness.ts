import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';
import type { IssueTokenOptions } from '@archinest/keycloak';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { AppModule } from '@/app.module.js';
import { configureApp } from '@/configs/app.setup.js';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import type { PersistenceDriver } from '@/configs/persistence.section.js';
import { PostgresContainer } from './containers.js';
import { ScenarioContext } from './scenario-context.js';

export class AppHarness {
  private constructor(
    private readonly database: PostgresContainer,
    private readonly app: INestApplication,
    readonly keycloak: KeycloakMock,
  ) {}

  static async start(): Promise<AppHarness> {
    const database = await PostgresContainer.start();
    await database.migrate();
    Object.assign(process.env, database.environment);
    const keycloak = new KeycloakMock();
    const identity = KeycloakModule.forTesting({ mock: keycloak, registerGuards: true });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register({ identity })] }).compile();
    const app = configureApp(moduleRef.createNestApplication());
    await app.init();
    return new AppHarness(database, app, keycloak);
  }

  get driver(): PersistenceDriver {
    return selectPersistenceDriver();
  }

  get http(): TestAgent {
    return request(this.app.getHttpServer());
  }

  bearer(options: IssueTokenOptions = {}): Promise<string> {
    return this.keycloak.issueToken(options).then((token) => `Bearer ${token}`);
  }

  newScenario(): ScenarioContext {
    return new ScenarioContext(this.database.connectionUri);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.database.stop();
  }
}
