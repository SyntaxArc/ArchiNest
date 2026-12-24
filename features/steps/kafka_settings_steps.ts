import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KafkaConfigSection } from '@archinest/core';
import { KafkaAdminAdapter, KafkaConsumerAdapter, KafkaProducerAdapter } from '@archinest/kafka';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { collectLogs, createAdmin, createConsumer, createProducer, kafkaConfig, record } from './kafka_support.js';

type ClientOptions = Record<string, unknown>;

const given = (value: string): string => (value === '-' ? '' : value);

function securityConfig(protocol: string, mechanism: string, username: string): KafkaConfigSection {
  const config = new KafkaConfigSection();
  config.SECURITY_PROTOCOL = given(protocol) as KafkaConfigSection['SECURITY_PROTOCOL'];
  config.SASL.MECHANISM = given(mechanism);
  config.SASL.USERNAME = given(username);
  config.SASL.PASSWORD = given(username) === '' ? '' : 'secret';
  return config;
}

async function certificateFile(world: ScenarioContext, name: string): Promise<string> {
  if (name === '-') return '';
  const directory = await mkdtemp(join(tmpdir(), 'kafka-ssl-'));
  world.onCleanup(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, name);
  await writeFile(path, 'placeholder');
  return path;
}

function optionsOf(client: object): ClientOptions {
  const key = Object.getOwnPropertySymbols(client).find((symbol) => symbol.description === 'plt.kafka.base.options');
  assert.ok(key, 'the client exposes no options');
  return Reflect.get(client, key) as ClientOptions;
}

function builtOptions(world: ScenarioContext, role: string, config: KafkaConfigSection): ClientOptions {
  if (role === 'client') return optionsOf(Reflect.get(createAdmin(world, config), 'admin') as object);
  if (role === 'producer') return optionsOf(Reflect.get(createProducer(world, 't', config), 'producer') as object);
  const consumer = createConsumer(world, { groupId: 'settings-group', topicList: ['t'] }, config);
  return optionsOf(Reflect.get(Reflect.get(consumer, 'source') as object, 'consumer') as object);
}

function firstRetryDelay(delay: unknown): unknown {
  return typeof delay === 'function' ? (delay as (client: unknown, operation: string, attempt: number) => number)(undefined, 'produce', 1) : delay;
}

function librdkafkaView(options: ClientOptions): Map<string, string> {
  const tls = options['tls'] as { ca?: unknown; cert?: unknown; key?: unknown; checkServerIdentity?: unknown } | undefined;
  const sasl = options['sasl'] as { mechanism?: string; username?: string; password?: string } | undefined;
  const transport = tls === undefined ? 'PLAINTEXT' : 'SSL';
  const entries: [string, unknown][] = [
    ['security.protocol', sasl === undefined ? transport : `SASL_${transport}`],
    ['sasl.mechanism', sasl?.mechanism],
    ['sasl.username', sasl?.username],
    ['sasl.password', sasl?.password],
    ['ssl.ca.location', tls?.ca],
    ['ssl.certificate.location', tls?.cert],
    ['ssl.key.location', tls?.key],
    [
      'ssl.endpoint.identification.algorithm',
      tls === undefined ? undefined : tls.checkServerIdentity === undefined ? 'https' : 'none',
    ],
    ['client.id', options['clientId']],
    ['connections.max.idle.ms', options['connectionsMaxIdle']],
    ['socket.timeout.ms', options['requestTimeout']],
    ['retry.backoff.ms', firstRetryDelay(options['retryDelay'])],
    ['group.instance.id', options['groupInstanceId']],
  ];
  return new Map(
    entries.flatMap(([name, value]) => {
      if (value === undefined) return [];
      return [[name, typeof value === 'string' || typeof value === 'number' ? `${value}` : 'set']];
    }),
  );
}

When(
  /^the Kafka settings are assembled with protocol (\S+), mechanism (\S+) and username (\S+) while warnings are collected$/,
  function (this: ScenarioContext, protocol: string, mechanism: string, username: string) {
    const warnings = collectLogs(this, 'warn');
    createAdmin(this, securityConfig(protocol, mechanism, username));
    this.store('kafka_warnings', warnings);
  },
);

Then('a configuration warning mentioning {string} should have been logged', function (this: ScenarioContext, text: string) {
  const warnings = this.require<string[]>('kafka_warnings');
  assert.ok(warnings.some((warning) => warning.includes(text)), warnings.join('\n'));
});

Then('no configuration warning should have been logged', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('kafka_warnings'), []);
});

When(/^I use a (producer|consumer) configured with an invalid setting$/, async function (this: ScenarioContext, role: string) {
  await record(this, () => {
    if (role === 'producer') return new KafkaProducerAdapter('invalid-topic', kafkaConfig({ ACKS: 'bogus' as never }));
    const config = kafkaConfig({ AUTO_OFFSET_RESET: 'bogus' as never });
    return new KafkaConsumerAdapter({ groupId: 'invalid-group', topicList: ['invalid-topic'] }, config);
  });
});

When(/^I create a consumer with (no topics or partitions|both topics and partitions)$/, async function (this: ScenarioContext, shape: string) {
  const both = shape === 'both topics and partitions';
  await record(
    this,
    () =>
      new KafkaConsumerAdapter(
        {
          groupId: 'argument-group',
          ...(both ? { topicList: ['argument-topic'], partitionList: [{ topic: 'argument-topic', partition: 0 }] } : {}),
        },
        kafkaConfig(),
      ),
  );
});

When(
  /^Kafka client settings are built for a (client|producer|consumer) with hostname verification (default|https|none)$/,
  function (this: ScenarioContext, role: string, setting: string) {
    const config = securityConfig('SASL_SSL', 'PLAIN', 'user');
    if (setting !== 'default') config.SSL.ENDPOINT_IDENTIFICATION_ALGORITHM = setting as 'https' | 'none';
    this.store('kafka_settings', librdkafkaView(builtOptions(this, role, config)));
  },
);

Then('the Kafka broker hostname verification should be {string}', function (this: ScenarioContext, expected: string) {
  const settings = this.require<Map<string, string>>('kafka_settings');
  assert.equal(settings.get('ssl.endpoint.identification.algorithm'), expected);
});

When(
  /^Kafka client settings are built for protocol (\S+) with mechanism (\S+), username (\S+), CA file (\S+), certificate (\S+) and key (\S+)$/,
  async function (this: ScenarioContext, protocol: string, mechanism: string, username: string, ca: string, cert: string, key: string) {
    const config = securityConfig(protocol, mechanism, username);
    config.SSL.CA_FILE = await certificateFile(this, ca);
    config.SSL.CERT_FILE = await certificateFile(this, cert);
    config.SSL.KEY_FILE = await certificateFile(this, key);
    this.store('kafka_settings', librdkafkaView(builtOptions(this, 'client', config)));
  },
);

Then('the Kafka client settings should include {string}', function (this: ScenarioContext, names: string) {
  const settings = this.require<Map<string, string>>('kafka_settings');
  for (const name of names.split(',')) assert.ok(settings.has(name), `${name} is missing`);
});

Then('the Kafka client settings should not include {string}', function (this: ScenarioContext, names: string) {
  const settings = this.require<Map<string, string>>('kafka_settings');
  for (const name of names.split(',')) assert.ok(!settings.has(name), `${name} is present`);
});

When(
  /^Kafka client settings are built for a (client|producer|consumer) with Kafka setting (\w+) set to (\S+)$/,
  function (this: ScenarioContext, role: string, setting: string, value: string) {
    const config = kafkaConfig();
    const isNumber = typeof Reflect.get(config, setting) === 'number';
    if (value !== 'unset') Reflect.set(config, setting, isNumber ? Number(value) : value);
    this.store('kafka_settings', librdkafkaView(builtOptions(this, role, config)));
  },
);

Then('the Kafka client option {string} should be {string}', function (this: ScenarioContext, option: string, expected: string) {
  const settings = this.require<Map<string, string>>('kafka_settings');
  assert.equal(settings.get(option) ?? 'absent', expected);
});

function validationIssues(protocol: string, mechanism: string, username: string): string[] {
  return securityConfig(protocol, mechanism, username).validate();
}

When(
  /^a Kafka configuration is validated with protocol (\S+), mechanism (\S+) and username (\S+)$/,
  async function (this: ScenarioContext, protocol: string, mechanism: string, username: string) {
    this.store('kafka_issues', validationIssues(protocol, mechanism, username));
    await record(this, () => new KafkaAdminAdapter(securityConfig(protocol, mechanism, username)));
  },
);

Then('the Kafka configuration should be rejected as incomplete', function (this: ScenarioContext) {
  assert.ok(this.require<string[]>('kafka_issues').some((issue) => issue.includes('incomplete')));
});

Then('the Kafka configuration should be rejected as an unknown protocol', function (this: ScenarioContext) {
  assert.ok(this.require<string[]>('kafka_issues').some((issue) => issue.includes('not a known security protocol')));
});
