import { Global, Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, OptionalFactoryDependency, Provider } from '@nestjs/common';
import { GLOBAL_CONFIG, resolveConfig } from '@archinest/core';
import type { BaseConfig, KafkaConfigSection } from '@archinest/core';
import { KafkaAdminAdapter } from './adapters/kafka-admin.adapter.js';
import { KafkaConsumerAdapter } from './adapters/kafka-consumer.adapter.js';
import { KafkaProducerAdapter } from './adapters/kafka-producer.adapter.js';
import { KafkaAdminPort } from './ports/kafka-admin.port.js';
import { KafkaConsumerPort } from './ports/kafka-consumer.port.js';
import { KafkaProducerPort } from './ports/kafka-producer.port.js';
import type { KafkaConsumerOptions, KafkaProducerOptions } from './ports/kafka.types.js';

export interface KafkaModuleOptions {
  config?: KafkaConfigSection;
  producer?: KafkaProducerOptions;
  consumer?: KafkaConsumerOptions;
}

export interface KafkaModuleFeatures {
  producer?: boolean;
  consumer?: boolean;
}

export interface KafkaModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'>, KafkaModuleFeatures {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => KafkaModuleOptions | Promise<KafkaModuleOptions>;
}

export interface KafkaTestingOptions {
  admin?: KafkaAdminPort;
  producer?: KafkaProducerPort;
  consumer?: KafkaConsumerPort;
}

const KAFKA_OPTIONS = Symbol('ARCHINEST_KAFKA_OPTIONS');

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`KafkaModule was asked for a ${name} but its options carry no ${name} settings`);
  return value;
}

function sectionOf(options: KafkaModuleOptions, config?: BaseConfig): KafkaConfigSection {
  return options.config ?? resolveConfig(config).KAFKA;
}

const adminProvider: Provider = {
  provide: KafkaAdminAdapter,
  useFactory: (options: KafkaModuleOptions, config?: BaseConfig) => new KafkaAdminAdapter(sectionOf(options, config)),
  inject: [KAFKA_OPTIONS, GLOBAL_CONFIG],
};

const producerProvider: Provider = {
  provide: KafkaProducerAdapter,
  useFactory: (options: KafkaModuleOptions, config?: BaseConfig) =>
    new KafkaProducerAdapter(required(options.producer, 'producer').topicName, sectionOf(options, config)),
  inject: [KAFKA_OPTIONS, GLOBAL_CONFIG],
};

const consumerProvider: Provider = {
  provide: KafkaConsumerAdapter,
  useFactory: (options: KafkaModuleOptions, config?: BaseConfig) =>
    new KafkaConsumerAdapter(required(options.consumer, 'consumer'), sectionOf(options, config)),
  inject: [KAFKA_OPTIONS, GLOBAL_CONFIG],
};

function featureModule(features: KafkaModuleFeatures): Pick<DynamicModule, 'module' | 'providers' | 'exports'> {
  const providers: Provider[] = [];
  const exported: InjectionToken[] = [];
  if (features.producer === true) {
    providers.push(producerProvider, { provide: KafkaProducerPort, useExisting: KafkaProducerAdapter });
    exported.push(KafkaProducerAdapter, KafkaProducerPort);
  }
  if (features.consumer === true) {
    providers.push(consumerProvider, { provide: KafkaConsumerPort, useExisting: KafkaConsumerAdapter });
    exported.push(KafkaConsumerAdapter, KafkaConsumerPort);
  }
  return { module: KafkaModule, providers, exports: exported };
}

@Global()
@Module({})
class KafkaTestingModule {}

@Global()
@Module({
  providers: [
    { provide: KAFKA_OPTIONS, useValue: {} },
    adminProvider,
    { provide: KafkaAdminPort, useExisting: KafkaAdminAdapter },
  ],
  exports: [KafkaAdminAdapter, KafkaAdminPort],
})
export class KafkaModule {
  static forRoot(options: KafkaModuleOptions = {}): DynamicModule {
    const feature = featureModule({ producer: options.producer !== undefined, consumer: options.consumer !== undefined });
    return { ...feature, providers: [{ provide: KAFKA_OPTIONS, useValue: options }, ...(feature.providers ?? [])] };
  }

  static forRootAsync(options: KafkaModuleAsyncOptions): DynamicModule {
    const feature = featureModule(options);
    return {
      ...feature,
      imports: options.imports ?? [],
      providers: [
        { provide: KAFKA_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        ...(feature.providers ?? []),
      ],
    };
  }

  static forTesting(options: KafkaTestingOptions): DynamicModule {
    const doubles = [
      [KafkaAdminPort, options.admin],
      [KafkaProducerPort, options.producer],
      [KafkaConsumerPort, options.consumer],
    ] as const;
    const providers = doubles.flatMap(([provide, useValue]) => (useValue === undefined ? [] : [{ provide, useValue }]));
    return { module: KafkaTestingModule, providers, exports: providers.map((provider) => provider.provide) };
  }
}
