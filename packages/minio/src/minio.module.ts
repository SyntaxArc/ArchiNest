import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { MinioConfigSection } from '@archinest/core';
import { MinioAdapter } from './adapters/minio.adapter.js';
import { MinioPort } from './ports/minio.port.js';

export interface MinioModuleOptions {
  config: MinioConfigSection;
}

export interface MinioModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => MinioModuleOptions | Promise<MinioModuleOptions>;
  isGlobal?: boolean;
}

export interface MinioTestingOptions {
  port: MinioPort;
  isGlobal?: boolean;
}

const MINIO_OPTIONS = Symbol('ARCHINEST_MINIO_OPTIONS');

@Module({})
export class MinioModule {
  static forRoot(options: MinioModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return MinioModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: MinioModuleAsyncOptions): DynamicModule {
    return {
      module: MinioModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: MINIO_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: MinioAdapter,
          useFactory: async (resolved: MinioModuleOptions) => {
            const adapter = new MinioAdapter(resolved.config);
            await adapter.connect();
            return adapter;
          },
          inject: [MINIO_OPTIONS],
        },
        { provide: MinioPort, useExisting: MinioAdapter },
      ],
      exports: [MinioAdapter, MinioPort],
    };
  }

  static forTesting(options: MinioTestingOptions): DynamicModule {
    return {
      module: MinioModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: MinioPort, useValue: options.port }],
      exports: [MinioPort],
    };
  }
}
