import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, SamanShaparakConfigSection } from '@archinest/core';
import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { SamanShaparakPaymentAdapter } from './adapters/saman-ipg.adapter.js';
import { SamanNeoPgShaparakPaymentAdapter } from './adapters/saman-neo-pg.adapter.js';
import { SamanShaparakPaymentPort } from './ports/saman-ipg.port.js';

export interface SamanIpgModuleOptions {
  config?: SamanShaparakConfigSection;
  neoPg?: boolean;
}

export interface SamanIpgModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => SamanIpgModuleOptions | Promise<SamanIpgModuleOptions>;
}

export interface SamanIpgTestingOptions {
  port: SamanShaparakPaymentPort;
}

const SAMAN_OPTIONS = Symbol('ARCHINEST_SAMAN_IPG_OPTIONS');

@Global()
@Module({
  providers: [
    { provide: SAMAN_OPTIONS, useValue: {} },
    {
      provide: SamanShaparakPaymentAdapter,
      useFactory: ({ config, neoPg }: SamanIpgModuleOptions, global?: BaseConfig) => {
        const Adapter = neoPg === true ? SamanNeoPgShaparakPaymentAdapter : SamanShaparakPaymentAdapter;
        return new Adapter(config ?? resolveConfig(global).SAMAN_SHAPARAK);
      },
      inject: [SAMAN_OPTIONS, GLOBAL_CONFIG],
    },
    { provide: SamanShaparakPaymentPort, useExisting: SamanShaparakPaymentAdapter },
  ],
  exports: [SamanShaparakPaymentAdapter, SamanShaparakPaymentPort],
})
export class SamanIpgModule {
  static forRoot(options: SamanIpgModuleOptions = {}): DynamicModule {
    return { module: SamanIpgModule, providers: [{ provide: SAMAN_OPTIONS, useValue: options }] };
  }

  static forRootAsync({ imports, inject, useFactory }: SamanIpgModuleAsyncOptions): DynamicModule {
    return {
      module: SamanIpgModule,
      imports: imports ?? [],
      providers: [{ provide: SAMAN_OPTIONS, useFactory, inject: inject ?? [] }],
    };
  }

  static forTesting({ port }: SamanIpgTestingOptions): DynamicModule {
    return { module: SamanIpgModule, providers: [{ provide: SamanShaparakPaymentAdapter, useValue: port }] };
  }
}
