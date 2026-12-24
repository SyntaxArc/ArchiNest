import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, MinioConfigSection } from '@archinest/core';
import { MinioAdapter } from './adapters/minio.adapter.js';
import { MinioPort } from './ports/minio.port.js';

export interface MinioModuleOptions {
  config?: MinioConfigSection;
}

export interface MinioModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => MinioModuleOptions | Promise<MinioModuleOptions>;
}

export interface MinioTestingOptions {
  port: MinioPort;
}

const MINIO_OPTIONS = Symbol('ARCHINEST_MINIO_OPTIONS');

const adapterProvider: Provider = {
  provide: MinioAdapter,
  useFactory: async (options: MinioModuleOptions, config?: BaseConfig): Promise<MinioAdapter> => {
    const adapter = new MinioAdapter(options.config ?? resolveConfig(config).MINIO);
    await adapter.connect();
    return adapter;
  },
  inject: [MINIO_OPTIONS, GLOBAL_CONFIG],
};

@Global()
@Module({
  providers: [{ provide: MINIO_OPTIONS, useValue: {} }, adapterProvider, { provide: MinioPort, useExisting: MinioAdapter }],
  exports: [MinioAdapter, MinioPort],
})
export class MinioModule {
  static forRoot(options: MinioModuleOptions = {}): DynamicModule {
    return { module: MinioModule, providers: [{ provide: MINIO_OPTIONS, useValue: options }] };
  }

  static forRootAsync(options: MinioModuleAsyncOptions): DynamicModule {
    return {
      module: MinioModule,
      imports: options.imports ?? [],
      providers: [{ provide: MINIO_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] }],
    };
  }

  static forTesting(options: MinioTestingOptions): DynamicModule {
    return { module: MinioModule, providers: [{ provide: MinioAdapter, useValue: options.port }] };
  }
}
