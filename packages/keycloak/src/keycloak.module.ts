import { Module } from '@nestjs/common';
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
  OptionalFactoryDependency,
  Provider,
  Type,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { KeycloakAdapter } from './keycloak.adapter.js';
import { KeycloakAuthGuard } from './keycloak-auth.guard.js';
import { KeycloakMock } from './keycloak.mock.js';
import { KeycloakPort } from './keycloak.port.js';
import { KeycloakConfigSection } from './keycloak.section.js';
import { RolesGuard } from './roles.guard.js';
import { BearerTokenExtractor, KeycloakTokenExtractor } from './token-extractor.js';

export interface KeycloakModuleOptions {
  config: KeycloakConfigSection;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

export interface KeycloakModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => KeycloakConfigSection | Promise<KeycloakConfigSection>;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

export interface KeycloakTestingModuleOptions {
  mock?: KeycloakMock;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

function guardProviders(registerGuards: boolean | undefined): Provider[] {
  const providers: Provider[] = [KeycloakAuthGuard, RolesGuard];
  if (registerGuards === true) {
    providers.push({ provide: APP_GUARD, useClass: KeycloakAuthGuard }, { provide: APP_GUARD, useClass: RolesGuard });
  }
  return providers;
}

@Module({})
export class KeycloakModule {
  static forRoot(options: KeycloakModuleOptions): DynamicModule {
    return KeycloakModule.forRootAsync({
      useFactory: () => options.config,
      registerGuards: options.registerGuards ?? false,
      ...(options.tokenExtractor === undefined ? {} : { tokenExtractor: options.tokenExtractor }),
    });
  }

  static forRootAsync(options: KeycloakModuleAsyncOptions): DynamicModule {
    return {
      module: KeycloakModule,
      global: true,
      imports: options.imports ?? [],
      providers: [
        { provide: KeycloakConfigSection, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: KeycloakPort,
          useFactory: (config: KeycloakConfigSection) => new KeycloakAdapter(config),
          inject: [KeycloakConfigSection],
        },
        { provide: KeycloakTokenExtractor, useClass: options.tokenExtractor ?? BearerTokenExtractor },
        ...guardProviders(options.registerGuards),
      ],
      exports: [KeycloakConfigSection, KeycloakPort, KeycloakTokenExtractor, KeycloakAuthGuard, RolesGuard],
    };
  }

  static forTesting(options: KeycloakTestingModuleOptions = {}): DynamicModule {
    const mock = options.mock ?? new KeycloakMock();
    const config = new KeycloakConfigSection();
    config.CLIENT_ID = mock.clientId;
    return {
      module: KeycloakModule,
      global: true,
      providers: [
        { provide: KeycloakConfigSection, useValue: config },
        { provide: KeycloakMock, useValue: mock },
        { provide: KeycloakPort, useExisting: KeycloakMock },
        { provide: KeycloakTokenExtractor, useClass: options.tokenExtractor ?? BearerTokenExtractor },
        ...guardProviders(options.registerGuards),
      ],
      exports: [KeycloakConfigSection, KeycloakMock, KeycloakPort, KeycloakTokenExtractor, KeycloakAuthGuard, RolesGuard],
    };
  }
}
