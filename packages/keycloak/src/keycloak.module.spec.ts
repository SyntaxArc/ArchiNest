import 'reflect-metadata';
import { BaseConfig, ConfigModule, KeycloakConfigSection } from '@archinest/core';
import { Test } from '@nestjs/testing';
import type { ModuleMetadata } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { KeycloakAdapter } from './adapters/keycloak.adapter.js';
import { KeycloakModule } from './keycloak.module.js';
import { KeycloakMock } from './mocks/keycloak.mock.js';
import { KeycloakPort } from './ports/keycloak.port.js';
import { OidcPort } from './protocols/oidc/oidc.port.js';

class AppConfig extends BaseConfig {}

const appConfig = (): AppConfig => AppConfig.load({ env: { KEYCLOAK__REALM_NAME: 'shop', KEYCLOAK__CLIENT_ID: 'api' } });

async function sectionOf(imports: NonNullable<ModuleMetadata['imports']>): Promise<KeycloakConfigSection> {
  const module = await Test.createTestingModule({ imports }).compile();
  expect(module.get(KeycloakPort, { strict: false })).toBeInstanceOf(KeycloakAdapter);
  expect(module.get(OidcPort, { strict: false })).toBeDefined();
  const section = module.get(KeycloakConfigSection, { strict: false });
  await module.close();
  return section;
}

describe('KeycloakModule', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('reads the global config as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());

    expect(await sectionOf([KeycloakModule])).toBe(config.KEYCLOAK);
  });

  it('reads the config that ConfigModule loaded', async () => {
    const config = appConfig();

    expect(await sectionOf([ConfigModule.forRoot(config), KeycloakModule])).toBe(config.KEYCLOAK);
  });

  it('takes a config from forRoot and forRootAsync without a global one', async () => {
    const section = appConfig().KEYCLOAK;

    expect(await sectionOf([KeycloakModule.forRoot({ config: section })])).toBe(section);
    expect(await sectionOf([KeycloakModule.forRootAsync({ useFactory: async () => section })])).toBe(section);
  });

  it('replaces the adapter with the mock in forTesting', async () => {
    const module = await Test.createTestingModule({ imports: [KeycloakModule.forTesting({ registerGuards: true })] }).compile();

    expect(module.get(KeycloakPort, { strict: false })).toBeInstanceOf(KeycloakMock);
    await module.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(Test.createTestingModule({ imports: [KeycloakModule] }).compile()).rejects.toThrow(/set global configs/);
  });
});
