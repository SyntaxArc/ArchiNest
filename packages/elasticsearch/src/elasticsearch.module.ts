import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { ElasticsearchConfigSection } from '@archinest/core';
import { ElasticsearchAdapter } from './adapters/elasticsearch.adapter.js';
import { ElasticsearchPort } from './ports/elasticsearch.port.js';

export interface ElasticsearchModuleOptions {
  config: ElasticsearchConfigSection;
}

export interface ElasticsearchModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ElasticsearchModuleOptions | Promise<ElasticsearchModuleOptions>;
  isGlobal?: boolean;
}

export interface ElasticsearchTestingOptions {
  port: ElasticsearchPort;
  isGlobal?: boolean;
}

const ELASTICSEARCH_OPTIONS = Symbol('ARCHINEST_ELASTICSEARCH_OPTIONS');

@Module({})
export class ElasticsearchModule {
  static forRoot(options: ElasticsearchModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return ElasticsearchModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: ElasticsearchModuleAsyncOptions): DynamicModule {
    return {
      module: ElasticsearchModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: ELASTICSEARCH_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: ElasticsearchAdapter,
          useFactory: (resolved: ElasticsearchModuleOptions) => new ElasticsearchAdapter(resolved.config),
          inject: [ELASTICSEARCH_OPTIONS],
        },
        { provide: ElasticsearchPort, useExisting: ElasticsearchAdapter },
      ],
      exports: [ElasticsearchAdapter, ElasticsearchPort],
    };
  }

  static forTesting(options: ElasticsearchTestingOptions): DynamicModule {
    return {
      module: ElasticsearchModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: ElasticsearchPort, useValue: options.port }],
      exports: [ElasticsearchPort],
    };
  }
}
