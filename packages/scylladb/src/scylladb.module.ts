import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { ScyllaDBConfigSection } from '@archinest/core';
import { ScyllaDBAdapter } from './adapters/scylladb.adapter.js';
import { ScyllaDBPort } from './ports/scylladb.port.js';

export interface ScyllaDBModuleOptions {
  config: ScyllaDBConfigSection;
}

export interface ScyllaDBModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ScyllaDBModuleOptions | Promise<ScyllaDBModuleOptions>;
  isGlobal?: boolean;
}

export interface ScyllaDBTestingOptions {
  port: ScyllaDBPort;
  isGlobal?: boolean;
}

const SCYLLADB_OPTIONS = Symbol('ARCHINEST_SCYLLADB_OPTIONS');

@Module({})
export class ScyllaDBModule {
  static forRoot(options: ScyllaDBModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return ScyllaDBModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: ScyllaDBModuleAsyncOptions): DynamicModule {
    return {
      module: ScyllaDBModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: SCYLLADB_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: ScyllaDBAdapter,
          useFactory: async (resolved: ScyllaDBModuleOptions) => {
            const adapter = new ScyllaDBAdapter(resolved.config);
            await adapter.connect();
            return adapter;
          },
          inject: [SCYLLADB_OPTIONS],
        },
        { provide: ScyllaDBPort, useExisting: ScyllaDBAdapter },
      ],
      exports: [ScyllaDBAdapter, ScyllaDBPort],
    };
  }

  static forTesting(options: ScyllaDBTestingOptions): DynamicModule {
    return {
      module: ScyllaDBModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: ScyllaDBPort, useValue: options.port }],
      exports: [ScyllaDBPort],
    };
  }
}
