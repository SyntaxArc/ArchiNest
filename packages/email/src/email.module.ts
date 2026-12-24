import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, EmailConfigSection } from '@archinest/core';
import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import { EmailAdapter } from './adapters/email.adapter.js';
import { EmailPort } from './ports/email.port.js';

export interface EmailModuleOptions {
  config?: EmailConfigSection;
}

export interface EmailModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => EmailModuleOptions | Promise<EmailModuleOptions>;
}

export interface EmailTestingOptions {
  port: EmailPort;
}

const EMAIL_OPTIONS = Symbol('ARCHINEST_EMAIL_OPTIONS');

@Global()
@Module({
  providers: [
    { provide: EMAIL_OPTIONS, useValue: {} },
    {
      provide: EmailAdapter,
      useFactory: (options: EmailModuleOptions, config?: BaseConfig) =>
        new EmailAdapter(options.config ?? resolveConfig(config).EMAIL),
      inject: [EMAIL_OPTIONS, GLOBAL_CONFIG],
    },
    { provide: EmailPort, useExisting: EmailAdapter },
  ],
  exports: [EmailAdapter, EmailPort],
})
export class EmailModule {
  static forRoot(options: EmailModuleOptions = {}): DynamicModule {
    return { module: EmailModule, providers: [{ provide: EMAIL_OPTIONS, useValue: options }] };
  }

  static forRootAsync({ imports, inject, useFactory }: EmailModuleAsyncOptions): DynamicModule {
    return {
      module: EmailModule,
      imports: imports ?? [],
      providers: [{ provide: EMAIL_OPTIONS, useFactory, inject: inject ?? [] }],
    };
  }

  static forTesting({ port }: EmailTestingOptions): DynamicModule {
    return { module: EmailModule, providers: [{ provide: EmailAdapter, useValue: port }] };
  }
}
