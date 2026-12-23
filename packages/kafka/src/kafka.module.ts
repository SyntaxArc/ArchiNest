import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import type { KafkaConfigSection } from '@archinest/core';
import { KafkaAdminAdapter } from './adapters/kafka-admin.adapter.js';
import { KafkaConsumerAdapter } from './adapters/kafka-consumer.adapter.js';
import { KafkaProducerAdapter } from './adapters/kafka-producer.adapter.js';
import { KafkaAdminPort } from './ports/kafka-admin.port.js';
import { KafkaConsumerPort } from './ports/kafka-consumer.port.js';
import { KafkaProducerPort } from './ports/kafka-producer.port.js';
import type { KafkaConsumerOptions, KafkaProducerOptions } from './ports/kafka.types.js';

export interface KafkaModuleOptions {
  config: KafkaConfigSection;
  producer?: KafkaProducerOptions;
  consumer?: KafkaConsumerOptions;
}

export interface KafkaModuleFeatures {
  producer?: boolean;
  consumer?: boolean;
  isGlobal?: boolean;
}

export interface KafkaModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'>, KafkaModuleFeatures {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => KafkaModuleOptions | Promise<KafkaModuleOptions>;
}

export interface KafkaTestingOptions {
  admin?: KafkaAdminPort;
  producer?: KafkaProducerPort;
  consumer?: KafkaConsumerPort;
  isGlobal?: boolean;
}

const KAFKA_OPTIONS = Symbol('ARCHINEST_KAFKA_OPTIONS');

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`KafkaModule was asked for a ${name} but its options carry no ${name} settings`);
  return value;
}

@Module({})
export class KafkaModule {
  static forRoot(options: KafkaModuleOptions & { isGlobal?: boolean }): DynamicModule {
    return KafkaModule.forRootAsync({
      useFactory: () => options,
      producer: options.producer !== undefined,
      consumer: options.consumer !== undefined,
      isGlobal: options.isGlobal,
    });
  }

  static forRootAsync(options: KafkaModuleAsyncOptions): DynamicModule {
    const providers: Provider[] = [
      { provide: KAFKA_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
      {
        provide: KafkaAdminAdapter,
        useFactory: (resolved: KafkaModuleOptions) => new KafkaAdminAdapter(resolved.config),
        inject: [KAFKA_OPTIONS],
      },
      { provide: KafkaAdminPort, useExisting: KafkaAdminAdapter },
    ];
    const exported: InjectionToken[] = [KafkaAdminAdapter, KafkaAdminPort];
    if (options.producer === true) {
      providers.push(
        {
          provide: KafkaProducerAdapter,
          useFactory: (resolved: KafkaModuleOptions) =>
            new KafkaProducerAdapter(required(resolved.producer, 'producer').topicName, resolved.config),
          inject: [KAFKA_OPTIONS],
        },
        { provide: KafkaProducerPort, useExisting: KafkaProducerAdapter },
      );
      exported.push(KafkaProducerAdapter, KafkaProducerPort);
    }
    if (options.consumer === true) {
      providers.push(
        {
          provide: KafkaConsumerAdapter,
          useFactory: (resolved: KafkaModuleOptions) =>
            new KafkaConsumerAdapter(resolved.config, required(resolved.consumer, 'consumer')),
          inject: [KAFKA_OPTIONS],
        },
        { provide: KafkaConsumerPort, useExisting: KafkaConsumerAdapter },
      );
      exported.push(KafkaConsumerAdapter, KafkaConsumerPort);
    }
    return {
      module: KafkaModule,
      global: options.isGlobal ?? true,
      imports: options.imports ?? [],
      providers,
      exports: exported,
    };
  }

  static forTesting(options: KafkaTestingOptions): DynamicModule {
    const doubles = [
      [KafkaAdminPort, options.admin],
      [KafkaProducerPort, options.producer],
      [KafkaConsumerPort, options.consumer],
    ] as const;
    const providers = doubles.flatMap(([provide, useValue]) => (useValue === undefined ? [] : [{ provide, useValue }]));
    return {
      module: KafkaModule,
      global: options.isGlobal ?? true,
      providers,
      exports: providers.map((provider) => provider.provide),
    };
  }
}
