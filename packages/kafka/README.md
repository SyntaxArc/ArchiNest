<!-- Generated from docs/tutorials/adapters/kafka.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/kafka

`@archinest/kafka` has three ports: `KafkaProducerPort`, `KafkaConsumerPort` and `KafkaAdminPort`. The adapters use
the JavaScript client `@platformatic/kafka`, so there is no native library to build.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/kafka/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/kafka/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/kafka @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `KAFKA` section reads `KAFKA__*` variables. Times are in milliseconds.

```bash
KAFKA__BROKERS_LIST=kafka-1.example.com:9092,kafka-2.example.com:9092
KAFKA__SECURITY_PROTOCOL=SASL_SSL
KAFKA__SASL__MECHANISM=SCRAM-SHA-512
KAFKA__SASL__USERNAME=orders
KAFKA__SASL__PASSWORD=change-me
```

| Field | Default | Meaning |
| --- | --- | --- |
| `BROKERS_LIST` | `localhost:9092` | Bootstrap brokers |
| `SECURITY_PROTOCOL` | `PLAINTEXT` | Also `SSL`, `SASL_PLAINTEXT`, `SASL_SSL` |
| `ACKS` | `all` | `0`, `1` or `all` |
| `ENABLE_IDEMPOTENCE` | `false` | Needs `ACKS=all` |
| `TRANSACTIONAL_ID` | empty | Needed for transactions, needs idempotence |
| `DELIVERY_TIMEOUT_MS` | `120000` | Time limit of one delivery |
| `TRANSACTION_TIMEOUT_MS` | unset | Time limit of a transaction, not below the delivery timeout |
| `COMPRESSION_TYPE` | empty | `gzip`, `snappy`, `lz4` or `zstd` |
| `AUTO_OFFSET_RESET` | `earliest` | Where a new group starts: `earliest`, `latest`, or `none` to raise an error |
| `GROUP_INSTANCE_ID` | empty | Static group membership |
| `MAX_POLL_INTERVAL_MS` | `300000` | A consumer that does not ask for messages for this long leaves the group |
| `ENABLE_AUTO_COMMIT` | `false` | When `true`, commits every 5 seconds |
| `ENABLE_AUTO_OFFSET_STORE` | unset | `false`: `commit()` and auto commit skip what you did not commit by message |
| `ISOLATION_LEVEL` | `read_uncommitted` | Use `read_committed` to skip aborted transactions |

`SSL__CA_FILE`, `SSL__CERT_FILE` and `SSL__KEY_FILE` are PEM file paths. See
[`KafkaConfigSection`](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.KafkaConfigSection) for the rest.

## Module wiring

The module reads `KAFKA` from the global configuration and is global. A plain `imports: [KafkaModule]` provides the admin
port. Topics and groups belong to the application, so name them in `forRoot` to get the producer and the consumer:

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { KafkaModule } from '@archinest/kafka';

export class AppConfig extends BaseConfig {}

@Module({
  imports: [
    ConfigModule.forRoot(AppConfig),
    KafkaModule.forRoot({
      producer: { topicName: 'orders' },
      consumer: { groupId: 'billing', topicList: ['orders'] },
    }),
  ],
})
export class AppModule {}
```

A consumer takes exactly one of `topicList` (group subscription) or `partitionList` (fixed partitions). With
`forRootAsync`, also set `producer: true` or `consumer: true` in the module options. For a second cluster, pass another
section as `config`.

Outside NestJS, create the adapters yourself: `new KafkaProducerAdapter('orders')`,
`new KafkaConsumerAdapter({ groupId, topicList })` and `new KafkaAdminAdapter()`.

## Manage topics

```ts
import { AlreadyExistsError } from '@archinest/core';
import { KafkaAdminPort } from '@archinest/kafka';

export async function ensureTopic(admin: KafkaAdminPort): Promise<void> {
  try {
    await admin.createTopic('orders', { numPartitions: 6, replicationFactor: 3 });
  } catch (error) {
    if (!(error instanceof AlreadyExistsError)) throw error;
  }
}
```

The defaults are 3 partitions and 1 replica. `listTopics` returns brokers and partition metadata, and `deleteTopic`
removes topics.

## Produce messages

A producer adapter is bound to one topic. `produce` queues the message and returns before the broker has accepted it.
A delivery failure is logged and passed to `onDelivery`. `flush` waits for the pending deliveries, but it does not
throw when one of them fails, so check `onDelivery` when the result matters.

`src/logics/order/order.logic.ts`

```ts
import { Injectable } from '@nestjs/common';
import { KafkaProducerPort } from '@archinest/kafka';

@Injectable()
export class OrderLogic {
  constructor(private readonly producer: KafkaProducerPort) {}

  async publish(orderId: string): Promise<void> {
    let failure: Error | undefined;
    await this.producer.produce(JSON.stringify({ orderId }), {
      key: orderId,
      onDelivery: (error) => {
        failure = error ?? undefined;
      },
    });
    await this.producer.flush(10);
    if (failure !== undefined) throw failure;
  }
}
```

`flush` takes a timeout in seconds. Messages with the same key go to the same partition, and to the one that an ArchiPy
producer picks. `validateHealthiness` throws
`UnavailableError` when the cluster cannot be reached.

### Transactions

Set `TRANSACTIONAL_ID` and `ENABLE_IDEMPOTENCE`. The transaction covers produced messages, not consumer offsets.
`commitTransaction` fails when one of the messages was not delivered.

```ts
import { KafkaProducerPort } from '@archinest/kafka';

export async function publishAll(producer: KafkaProducerPort, messages: string[]): Promise<void> {
  await producer.beginTransaction();
  try {
    for (const message of messages) await producer.produce(message);
    await producer.commitTransaction();
  } catch (error) {
    await producer.abortTransaction();
    throw error;
  }
}
```

## Consume messages

`batchConsume(count, timeoutSeconds)` returns up to `count` messages (default 500, 1 second), and `poll` returns one
or `undefined`. Commit after the work is done. Delivery is then at least once, so make the handler idempotent.

```ts
import { KafkaConsumerPort, type KafkaMessage } from '@archinest/kafka';

export async function consumeOnce(
  consumer: KafkaConsumerPort,
  handle: (message: KafkaMessage) => Promise<void>,
): Promise<number> {
  const messages = await consumer.batchConsume(100, 5);
  for (const message of messages) await handle(message);
  if (messages.length > 0) await consumer.commit(undefined, false);
  return messages.length;
}
```

`commit()` commits what has been consumed, and `commit(message)` commits up to that message. The second argument
`false` waits for the broker and throws on failure. The default does not wait, and reports the result to `onCommit`
in the consumer options. `value` and `key` are `Buffer | null`, and `offset` is a `bigint`.

> **Warning**
>
> With `ENABLE_AUTO_COMMIT`, offsets of received messages are committed on a timer, even if the handler has not
> finished. A crash can then lose messages.

Call `subscribe(topics, { onAssign, onRevoke })` to change the topics and follow rebalances. A name that starts with `^`
is a pattern, such as `^orders\..*`; topics created later are found within 30 seconds. `assign(partitions)` reads fixed
partitions, from the committed offset or from the `offset` you give:

```ts
import { KafkaConsumerPort } from '@archinest/kafka';

export function replay(consumer: KafkaConsumerPort): Promise<void> {
  return consumer.assign([{ topic: 'orders', partition: 0, offset: 0n }]);
}
```

## Error handling

| Failure | Error class |
| --- | --- |
| Broker or coordinator unavailable | `ServiceUnavailableError` |
| Network failure | `NetworkError` |
| Timeout | `ConnectionTimeoutError` |
| Authentication or authorisation | `UnauthenticatedError`, `PermissionDeniedError` |
| Topic exists or is missing | `AlreadyExistsError`, `NotFoundError` |
| Full producer queue | `ResourceExhaustedError` |
| Invalid argument, such as a bad topic name | `InvalidArgumentError` |

The classes are in `@archinest/core`. The client error is kept as `cause`.

## Testing

`KafkaModule.forTesting` takes your own implementations of the ports. There is no built-in mock.

`src/order-demo.ts`

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { KafkaModule, KafkaProducerPort, type ProduceOptions } from '@archinest/kafka';
import { OrderLogic } from './logics/order/order.logic.js';

class RecordingProducer extends KafkaProducerPort {
  readonly sent: string[] = [];

  async produce(message: string | Buffer, _options?: ProduceOptions): Promise<void> {
    this.sent.push(message.toString());
  }
  async flush(): Promise<void> {}
  async beginTransaction(): Promise<void> {}
  async commitTransaction(): Promise<void> {}
  async abortTransaction(): Promise<void> {}
  async validateHealthiness(): Promise<void> {}
  async listTopics() {
    return { brokers: [], controllerId: 0, topics: new Map() };
  }
  async close(): Promise<void> {}
}

const producer = new RecordingProducer();
const moduleRef = await Test.createTestingModule({
  imports: [KafkaModule.forTesting({ producer })],
  providers: [OrderLogic],
}).compile();

await moduleRef.get(OrderLogic).publish('42');
console.log(producer.sent);
await moduleRef.close();
```

Output:

```text
[ '{"orderId":"42"}' ]
```

## See also

- [Observability](https://syntaxarc.github.io/ArchiNest/tutorials/observability/)
- [Testing strategy](https://syntaxarc.github.io/ArchiNest/tutorials/testing_strategy/)
- [Kafka API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/kafka/#kafka.KafkaProducerAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
