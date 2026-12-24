import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, VaultConfigSection } from '@archinest/core';
import { VaultAdapter } from './adapters/vault.adapter.js';
import { VaultPort } from './ports/vault.port.js';

export interface VaultModuleOptions {
  config?: VaultConfigSection;
}

export interface VaultModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => VaultModuleOptions | Promise<VaultModuleOptions>;
}

export interface VaultTestingOptions {
  port: VaultPort;
}

const VAULT_OPTIONS = Symbol('ARCHINEST_VAULT_OPTIONS');

const adapterProvider: Provider = {
  provide: VaultAdapter,
  useFactory: async (options: VaultModuleOptions, config?: BaseConfig): Promise<VaultAdapter> => {
    const adapter = new VaultAdapter(options.config ?? resolveConfig(config).VAULT);
    await adapter.connect();
    return adapter;
  },
  inject: [VAULT_OPTIONS, GLOBAL_CONFIG],
};

@Global()
@Module({
  providers: [{ provide: VAULT_OPTIONS, useValue: {} }, adapterProvider, { provide: VaultPort, useExisting: VaultAdapter }],
  exports: [VaultAdapter, VaultPort],
})
export class VaultModule {
  static forRoot(options: VaultModuleOptions = {}): DynamicModule {
    return { module: VaultModule, providers: [{ provide: VAULT_OPTIONS, useValue: options }] };
  }

  static forRootAsync(options: VaultModuleAsyncOptions): DynamicModule {
    return {
      module: VaultModule,
      imports: options.imports ?? [],
      providers: [{ provide: VAULT_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] }],
    };
  }

  static forTesting(options: VaultTestingOptions): DynamicModule {
    return { module: VaultModule, providers: [{ provide: VaultAdapter, useValue: options.port }] };
  }
}
