import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { TemporalConfigSection } from '@archinest/core';
import type { TemporalAdapterOptions } from './adapters/temporal-connection.js';
import { TemporalAdapter } from './adapters/temporal.adapter.js';
import { TemporalWorkerManager } from './adapters/worker-manager.adapter.js';
import { TemporalPort } from './ports/temporal.port.js';
import { WorkerPort } from './ports/worker.port.js';

export interface TemporalModuleOptions extends TemporalAdapterOptions {
  config: TemporalConfigSection;
}

export interface TemporalModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => TemporalModuleOptions | Promise<TemporalModuleOptions>;
  isGlobal?: boolean;
}

export interface TemporalTestingOptions {
  port: TemporalPort;
  workers?: WorkerPort;
  isGlobal?: boolean;
}

const TEMPORAL_OPTIONS = Symbol('ARCHINEST_TEMPORAL_OPTIONS');

@Module({})
export class TemporalModule {
  static forRoot(options: TemporalModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return TemporalModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: TemporalModuleAsyncOptions): DynamicModule {
    return {
      module: TemporalModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: TEMPORAL_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: TemporalAdapter,
          useFactory: ({ config, ...rest }: TemporalModuleOptions) => new TemporalAdapter(config, rest),
          inject: [TEMPORAL_OPTIONS],
        },
        {
          provide: TemporalWorkerManager,
          useFactory: ({ config, ...rest }: TemporalModuleOptions) => new TemporalWorkerManager(config, rest),
          inject: [TEMPORAL_OPTIONS],
        },
        { provide: TemporalPort, useExisting: TemporalAdapter },
        { provide: WorkerPort, useExisting: TemporalWorkerManager },
      ],
      exports: [TemporalAdapter, TemporalPort, TemporalWorkerManager, WorkerPort],
    };
  }

  static forTesting(options: TemporalTestingOptions): DynamicModule {
    const providers = [
      { provide: TemporalPort, useValue: options.port },
      ...(options.workers === undefined ? [] : [{ provide: WorkerPort, useValue: options.workers }]),
    ];
    return {
      module: TemporalModule,
      global: options.isGlobal ?? true,
      providers,
      exports: providers.map((provider) => provider.provide),
    };
  }
}
