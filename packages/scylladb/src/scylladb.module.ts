import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, ScyllaDBConfigSection } from '@archinest/core';
import { ScyllaDBAdapter } from './adapters/scylladb.adapter.js';
import { ScyllaDBPort } from './ports/scylladb.port.js';

export interface ScyllaDBModuleOptions {
  config?: ScyllaDBConfigSection;
}

export interface ScyllaDBModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ScyllaDBModuleOptions | Promise<ScyllaDBModuleOptions>;
}

export interface ScyllaDBTestingOptions {
  port: ScyllaDBPort;
}

const SCYLLADB_OPTIONS = Symbol('ARCHINEST_SCYLLADB_OPTIONS');

const adapterProvider: Provider = {
  provide: ScyllaDBAdapter,
  useFactory: async (options: ScyllaDBModuleOptions, config?: BaseConfig): Promise<ScyllaDBAdapter> => {
    const adapter = new ScyllaDBAdapter(options.config ?? resolveConfig(config).SCYLLADB);
    await adapter.connect();
    return adapter;
  },
  inject: [SCYLLADB_OPTIONS, GLOBAL_CONFIG],
};

@Global()
@Module({
  providers: [{ provide: SCYLLADB_OPTIONS, useValue: {} }, adapterProvider, { provide: ScyllaDBPort, useExisting: ScyllaDBAdapter }],
  exports: [ScyllaDBAdapter, ScyllaDBPort],
})
export class ScyllaDBModule {
  static forRoot(options: ScyllaDBModuleOptions = {}): DynamicModule {
    return { module: ScyllaDBModule, providers: [{ provide: SCYLLADB_OPTIONS, useValue: options }] };
  }

  static forRootAsync(options: ScyllaDBModuleAsyncOptions): DynamicModule {
    return {
      module: ScyllaDBModule,
      imports: options.imports ?? [],
      providers: [{ provide: SCYLLADB_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] }],
    };
  }

  static forTesting(options: ScyllaDBTestingOptions): DynamicModule {
    return { module: ScyllaDBModule, providers: [{ provide: ScyllaDBAdapter, useValue: options.port }] };
  }
}
