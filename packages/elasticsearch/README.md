# @archinest/elasticsearch

Elasticsearch adapter for [ArchiNest](https://github.com/SyntaxArc/ArchiNest).

## Install

```
npm install @archinest/core @archinest/elasticsearch @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { ElasticsearchConfigSection } from '@archinest/core';
import { ElasticsearchModule, ElasticsearchPort } from '@archinest/elasticsearch';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Catalog {
  constructor(private readonly search: ElasticsearchPort) {}

  has(id: string): Promise<boolean> {
    return this.search.exists('products', id);
  }
}

@Module({ imports: [ElasticsearchModule.forRoot({ config: new ElasticsearchConfigSection() })], providers: [Catalog] })
export class AppModule {}
```

Settings are in `ElasticsearchConfigSection` of `@archinest/core`, with environment names `ELASTIC__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
