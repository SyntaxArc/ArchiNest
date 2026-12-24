import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { KafkaAdminAdapter } from './adapters/kafka-admin.adapter.js';
import { KafkaConsumerAdapter } from './adapters/kafka-consumer.adapter.js';
import { KafkaProducerAdapter } from './adapters/kafka-producer.adapter.js';
import { KafkaModule } from './kafka.module.js';
import { KafkaAdminPort } from './ports/kafka-admin.port.js';
import { KafkaConsumerPort } from './ports/kafka-consumer.port.js';
import { KafkaProducerPort } from './ports/kafka-producer.port.js';

const features = { producer: { topicName: 'orders' }, consumer: { groupId: 'billing', topicList: ['orders'] } };

function appConfig(): BaseConfig {
  return BaseConfig.load({ env: { KAFKA__BROKERS_LIST: 'kafka.internal:9092' } });
}

async function compile(imports: Parameters<typeof Test.createTestingModule>[0]['imports']) {
  return Test.createTestingModule({ imports: imports ?? [] }).compile();
}

describe('KafkaModule', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('gives the admin adapter as a plain import', async () => {
    const config = BaseConfig.setGlobal(appConfig());
    const moduleRef = await compile([KafkaModule]);

    expect(moduleRef.get(KafkaAdminPort)).toBe(moduleRef.get(KafkaAdminAdapter));
    expect(moduleRef.get(KafkaAdminAdapter)).toHaveProperty('config', config.KAFKA);
    expect(() => moduleRef.get(KafkaProducerPort)).toThrow();
    await moduleRef.close();
  });

  it('adds the producer and the consumer with forRoot, from the global config', async () => {
    const config = appConfig();
    const moduleRef = await compile([ConfigModule.forRoot(config), KafkaModule.forRoot(features)]);

    expect(moduleRef.get(KafkaProducerPort)).toBe(moduleRef.get(KafkaProducerAdapter));
    expect(moduleRef.get(KafkaConsumerPort)).toBe(moduleRef.get(KafkaConsumerAdapter));
    expect(moduleRef.get(KafkaProducerAdapter)).toHaveProperty('config', config.KAFKA);
    expect(moduleRef.get(KafkaAdminAdapter)).toHaveProperty('config', config.KAFKA);
    await moduleRef.close();
  });

  it('takes a config in forRoot and forRootAsync', async () => {
    const section = appConfig().KAFKA;
    for (const module of [
      KafkaModule.forRoot({ ...features, config: section }),
      KafkaModule.forRootAsync({ producer: true, useFactory: () => ({ ...features, config: section }) }),
    ]) {
      const moduleRef = await compile([module]);
      expect(moduleRef.get(KafkaProducerAdapter)).toHaveProperty('config', section);
      await moduleRef.close();
    }
  });

  it('refuses a producer without producer settings', async () => {
    BaseConfig.setGlobal(appConfig());

    await expect(compile([KafkaModule.forRootAsync({ producer: true, useFactory: () => ({}) })])).rejects.toThrow(
      'carry no producer settings',
    );
  });

  it('uses the doubles of forTesting without a config', async () => {
    const producer = {} as KafkaProducerPort;
    const moduleRef = await compile([KafkaModule.forTesting({ producer })]);

    expect(moduleRef.get(KafkaProducerPort)).toBe(producer);
    await moduleRef.close();
  });

  it('says how to set the global config when there is none', async () => {
    await expect(compile([KafkaModule])).rejects.toThrow('You should set global configs');
  });
});
