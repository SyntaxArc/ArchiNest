# @archinest/kafka

Kafka producer, consumer and admin adapters for [ArchiNest](https://github.com/SyntaxArc/ArchiNest), on the pure JavaScript client `@platformatic/kafka`.

## Install

```
npm install @archinest/core @archinest/kafka @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { KafkaConfigSection } from '@archinest/core';
import { KafkaModule, KafkaProducerPort } from '@archinest/kafka';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Orders {
  constructor(private readonly producer: KafkaProducerPort) {}

  async placed(id: string): Promise<void> {
    await this.producer.produce(JSON.stringify({ id }));
    await this.producer.flush();
  }
}

@Module({
  imports: [KafkaModule.forRoot({ config: new KafkaConfigSection(), producer: { topicName: 'orders' } })],
  providers: [Orders],
})
export class AppModule {}
```

`KafkaConsumerPort` and `KafkaAdminPort` are injected the same way. Settings are in `KafkaConfigSection` of `@archinest/core`, with environment names `KAFKA__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
