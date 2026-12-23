import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { SamanShaparakConfigSection } from '@archinest/core';
import { SamanShaparakPaymentAdapter } from './adapters/saman-ipg.adapter.js';
import { SamanNeoPgShaparakPaymentAdapter } from './adapters/saman-neo-pg.adapter.js';
import { SamanShaparakPaymentPort } from './ports/saman-ipg.port.js';

export interface SamanIpgModuleOptions {
  config: SamanShaparakConfigSection;
  neoPg?: boolean;
}

export interface SamanIpgModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => SamanIpgModuleOptions | Promise<SamanIpgModuleOptions>;
  isGlobal?: boolean;
}

export interface SamanIpgTestingOptions {
  port: SamanShaparakPaymentPort;
  isGlobal?: boolean;
}

const SAMAN_OPTIONS = Symbol('ARCHINEST_SAMAN_IPG_OPTIONS');

@Module({})
export class SamanIpgModule {
  static forRoot(options: SamanIpgModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return SamanIpgModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: SamanIpgModuleAsyncOptions): DynamicModule {
    return {
      module: SamanIpgModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: SAMAN_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: SamanShaparakPaymentAdapter,
          useFactory: ({ config, neoPg }: SamanIpgModuleOptions) =>
            neoPg === true ? new SamanNeoPgShaparakPaymentAdapter(config) : new SamanShaparakPaymentAdapter(config),
          inject: [SAMAN_OPTIONS],
        },
        { provide: SamanShaparakPaymentPort, useExisting: SamanShaparakPaymentAdapter },
      ],
      exports: [SamanShaparakPaymentAdapter, SamanShaparakPaymentPort],
    };
  }

  static forTesting(options: SamanIpgTestingOptions): DynamicModule {
    return {
      module: SamanIpgModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: SamanShaparakPaymentPort, useValue: options.port }],
      exports: [SamanShaparakPaymentPort],
    };
  }
}
