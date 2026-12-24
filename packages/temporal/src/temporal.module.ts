import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, TemporalConfigSection } from '@archinest/core';
import { ActivityExplorer } from './activities/activity-explorer.js';
import type { TemporalAdapterOptions } from './adapters/temporal-connection.js';
import { TemporalAdapter } from './adapters/temporal.adapter.js';
import { TemporalWorkerManager } from './adapters/worker-manager.adapter.js';
import { TemporalPort } from './ports/temporal.port.js';
import { WorkerPort } from './ports/worker.port.js';

export interface TemporalModuleOptions extends TemporalAdapterOptions {
  config?: TemporalConfigSection;
}

export interface TemporalModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => TemporalModuleOptions | Promise<TemporalModuleOptions>;
}

export interface TemporalTestingOptions {
  port: TemporalPort;
  workers?: WorkerPort;
}

interface TemporalSettings {
  section: TemporalConfigSection;
  options: TemporalAdapterOptions;
}

const TEMPORAL_OPTIONS = Symbol('ARCHINEST_TEMPORAL_OPTIONS');
const TEMPORAL_SETTINGS = Symbol('ARCHINEST_TEMPORAL_SETTINGS');

function resolveSettings({ config: section, ...options }: TemporalModuleOptions, provided?: BaseConfig): TemporalSettings {
  const global = section === undefined ? resolveConfig(provided) : provided;
  const otel = options.otel ?? (global?.OTEL.IS_ENABLED === true ? global.OTEL : undefined);
  return {
    section: section ?? resolveConfig(global).TEMPORAL,
    options: otel === undefined ? options : { ...options, otel },
  };
}

const providers: Provider[] = [
  { provide: TEMPORAL_SETTINGS, useFactory: resolveSettings, inject: [TEMPORAL_OPTIONS, GLOBAL_CONFIG] },
  {
    provide: TemporalAdapter,
    useFactory: ({ section, options }: TemporalSettings) => new TemporalAdapter(section, options),
    inject: [TEMPORAL_SETTINGS],
  },
  { provide: ActivityExplorer, useFactory: (discovery: DiscoveryService) => new ActivityExplorer(discovery), inject: [DiscoveryService] },
  {
    provide: TemporalWorkerManager,
    useFactory: ({ section, options }: TemporalSettings, explorer: ActivityExplorer) =>
      new TemporalWorkerManager(section, options, () => explorer.activities()),
    inject: [TEMPORAL_SETTINGS, ActivityExplorer],
  },
  { provide: TemporalPort, useExisting: TemporalAdapter },
  { provide: WorkerPort, useExisting: TemporalWorkerManager },
];

@Module({})
class TemporalTestingModule {}

@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [{ provide: TEMPORAL_OPTIONS, useValue: {} }, ...providers],
  exports: [TemporalAdapter, TemporalPort, TemporalWorkerManager, WorkerPort],
})
export class TemporalModule {
  static forRoot(options: TemporalModuleOptions = {}): DynamicModule {
    return { module: TemporalModule, providers: [{ provide: TEMPORAL_OPTIONS, useValue: options }] };
  }

  static forRootAsync({ imports, inject, useFactory }: TemporalModuleAsyncOptions): DynamicModule {
    return {
      module: TemporalModule,
      imports: imports ?? [],
      providers: [{ provide: TEMPORAL_OPTIONS, useFactory, inject: inject ?? [] }],
    };
  }

  static forTesting(options: TemporalTestingOptions): DynamicModule {
    const fakes = [
      { provide: TemporalPort, useValue: options.port },
      ...(options.workers === undefined ? [] : [{ provide: WorkerPort, useValue: options.workers }]),
    ];
    return {
      module: TemporalTestingModule,
      global: true,
      providers: fakes,
      exports: fakes.map((fake) => fake.provide),
    };
  }
}
