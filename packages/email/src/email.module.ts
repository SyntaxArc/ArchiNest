import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { EmailConfigSection } from '@archinest/core';
import { EmailAdapter } from './adapters/email.adapter.js';
import { EmailPort } from './ports/email.port.js';

export interface EmailModuleOptions {
  config: EmailConfigSection;
}

export interface EmailModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => EmailModuleOptions | Promise<EmailModuleOptions>;
  isGlobal?: boolean;
}

export interface EmailTestingOptions {
  port: EmailPort;
  isGlobal?: boolean;
}

const EMAIL_OPTIONS = Symbol('ARCHINEST_EMAIL_OPTIONS');

@Module({})
export class EmailModule {
  static forRoot(options: EmailModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return EmailModule.forRootAsync({ useFactory: () => options, isGlobal: options.isGlobal });
  }

  static forRootAsync(options: EmailModuleAsyncOptions): DynamicModule {
    return {
      module: EmailModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers: [
        { provide: EMAIL_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        {
          provide: EmailAdapter,
          useFactory: (resolved: EmailModuleOptions) => new EmailAdapter(resolved.config),
          inject: [EMAIL_OPTIONS],
        },
        { provide: EmailPort, useExisting: EmailAdapter },
      ],
      exports: [EmailAdapter, EmailPort],
    };
  }

  static forTesting(options: EmailTestingOptions): DynamicModule {
    return {
      module: EmailModule,
      global: options.isGlobal ?? true,
      providers: [{ provide: EmailPort, useValue: options.port }],
      exports: [EmailPort],
    };
  }
}
