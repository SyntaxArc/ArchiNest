import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, ElasticsearchConfigSection } from '@archinest/core';
import { ElasticsearchAdapter } from './adapters/elasticsearch.adapter.js';
import { ElasticsearchPort } from './ports/elasticsearch.port.js';

export interface ElasticsearchModuleOptions {
  config?: ElasticsearchConfigSection;
}

export interface ElasticsearchModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ElasticsearchModuleOptions | Promise<ElasticsearchModuleOptions>;
}

export interface ElasticsearchTestingOptions {
  port: ElasticsearchPort;
}

const ELASTICSEARCH_OPTIONS = Symbol('ARCHINEST_ELASTICSEARCH_OPTIONS');

const adapterProvider: Provider = {
  provide: ElasticsearchAdapter,
  useFactory: (options: ElasticsearchModuleOptions, config?: BaseConfig): ElasticsearchAdapter => new ElasticsearchAdapter(options.config ?? resolveConfig(config).ELASTIC),
  inject: [ELASTICSEARCH_OPTIONS, GLOBAL_CONFIG],
};

@Global()
@Module({
  providers: [{ provide: ELASTICSEARCH_OPTIONS, useValue: {} }, adapterProvider, { provide: ElasticsearchPort, useExisting: ElasticsearchAdapter }],
  exports: [ElasticsearchAdapter, ElasticsearchPort],
})
export class ElasticsearchModule {
  static forRoot(options: ElasticsearchModuleOptions = {}): DynamicModule {
    return { module: ElasticsearchModule, providers: [{ provide: ELASTICSEARCH_OPTIONS, useValue: options }] };
  }

  static forRootAsync(options: ElasticsearchModuleAsyncOptions): DynamicModule {
    return {
      module: ElasticsearchModule,
      imports: options.imports ?? [],
      providers: [{ provide: ELASTICSEARCH_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] }],
    };
  }

  static forTesting(options: ElasticsearchTestingOptions): DynamicModule {
    return { module: ElasticsearchModule, providers: [{ provide: ElasticsearchAdapter, useValue: options.port }] };
  }
}
