import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { VaultConfigSection } from '@archinest/core';
import { VaultAdapter } from './adapters/vault.adapter.js';
import { VaultPort } from './ports/vault.port.js';

export interface VaultModuleOptions {
  config: VaultConfigSection;
}

export interface VaultModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => VaultModuleOptions | Promise<VaultModuleOptions>;
  isGlobal?: boolean;
}

export interface VaultTestingOptions {
  port: VaultPort;
  isGlobal?: boolean;
}

const VAULT_OPTIONS = Symbol('ARCHINEST_VAULT_OPTIONS');

@Module({})
export class VaultModule {
  static forRoot(options: VaultModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return VaultModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: VaultModuleAsyncOptions): DynamicModule {
    return {
      module: VaultModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: VAULT_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: VaultAdapter,
          useFactory: async (resolved: VaultModuleOptions) => {
            const adapter = new VaultAdapter(resolved.config);
            await adapter.connect();
            return adapter;
          },
          inject: [VAULT_OPTIONS],
        },
        { provide: VaultPort, useExisting: VaultAdapter },
      ],
      exports: [VaultAdapter, VaultPort],
    };
  }

  static forTesting(options: VaultTestingOptions): DynamicModule {
    return {
      module: VaultModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: VaultPort, useValue: options.port }],
      exports: [VaultPort],
    };
  }
}
