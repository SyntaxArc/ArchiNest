import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, ParsianShaparakConfigSection } from '@archinest/core';
import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { ParsianShaparakPaymentAdapter } from './adapters/parsian-ipg.adapter.js';
import { ParsianShaparakPaymentPort } from './ports/parsian-ipg.port.js';

export interface ParsianIpgModuleOptions {
  config?: ParsianShaparakConfigSection;
}

export interface ParsianIpgModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ParsianIpgModuleOptions | Promise<ParsianIpgModuleOptions>;
}

export interface ParsianIpgTestingOptions {
  port: ParsianShaparakPaymentPort;
}

const PARSIAN_OPTIONS = Symbol('ARCHINEST_PARSIAN_OPTIONS');

@Global()
@Module({
  providers: [
    { provide: PARSIAN_OPTIONS, useValue: {} },
    {
      provide: ParsianShaparakPaymentAdapter,
      useFactory: async (options: ParsianIpgModuleOptions, config?: BaseConfig) => {
        const adapter = new ParsianShaparakPaymentAdapter(options.config ?? resolveConfig(config).PARSIAN_SHAPARAK);
        await adapter.connect();
        return adapter;
      },
      inject: [PARSIAN_OPTIONS, GLOBAL_CONFIG],
    },
    { provide: ParsianShaparakPaymentPort, useExisting: ParsianShaparakPaymentAdapter },
  ],
  exports: [ParsianShaparakPaymentAdapter, ParsianShaparakPaymentPort],
})
export class ParsianIpgModule {
  static forRoot(options: ParsianIpgModuleOptions = {}): DynamicModule {
    return { module: ParsianIpgModule, providers: [{ provide: PARSIAN_OPTIONS, useValue: options }] };
  }

  static forRootAsync({ imports, inject, useFactory }: ParsianIpgModuleAsyncOptions): DynamicModule {
    return {
      module: ParsianIpgModule,
      imports: imports ?? [],
      providers: [{ provide: PARSIAN_OPTIONS, useFactory, inject: inject ?? [] }],
    };
  }

  static forTesting({ port }: ParsianIpgTestingOptions): DynamicModule {
    return { module: ParsianIpgModule, providers: [{ provide: ParsianShaparakPaymentAdapter, useValue: port }] };
  }
}
