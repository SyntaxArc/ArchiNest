import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { ParsianShaparakConfigSection } from '@archinest/core';
import { ParsianShaparakPaymentAdapter } from './adapters/parsian-ipg.adapter.js';
import { ParsianShaparakPaymentPort } from './ports/parsian-ipg.port.js';

export interface ParsianIpgModuleOptions {
  config: ParsianShaparakConfigSection;
}

export interface ParsianIpgModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ParsianIpgModuleOptions | Promise<ParsianIpgModuleOptions>;
  isGlobal?: boolean;
}

export interface ParsianIpgTestingOptions {
  port: ParsianShaparakPaymentPort;
  isGlobal?: boolean;
}

const PARSIAN_OPTIONS = Symbol('ARCHINEST_PARSIAN_OPTIONS');

@Module({})
export class ParsianIpgModule {
  static forRoot(options: ParsianIpgModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return ParsianIpgModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: ParsianIpgModuleAsyncOptions): DynamicModule {
    return {
      module: ParsianIpgModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: PARSIAN_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: ParsianShaparakPaymentAdapter,
          useFactory: async (resolved: ParsianIpgModuleOptions) => {
            const adapter = new ParsianShaparakPaymentAdapter(resolved.config);
            await adapter.connect();
            return adapter;
          },
          inject: [PARSIAN_OPTIONS],
        },
        { provide: ParsianShaparakPaymentPort, useExisting: ParsianShaparakPaymentAdapter },
      ],
      exports: [ParsianShaparakPaymentAdapter, ParsianShaparakPaymentPort],
    };
  }

  static forTesting(options: ParsianIpgTestingOptions): DynamicModule {
    return {
      module: ParsianIpgModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: ParsianShaparakPaymentPort, useValue: options.port }],
      exports: [ParsianShaparakPaymentPort],
    };
  }
}
