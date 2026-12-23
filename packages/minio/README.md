# @archinest/minio

S3-compatible object storage for [ArchiNest](https://github.com/SyntaxArc/ArchiNest), on the AWS S3 SDK.

## Install

```
npm install @archinest/core @archinest/minio @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later. The packages are ES modules.

## Usage

```ts
import { MinioConfigSection } from '@archinest/core';
import { MinioModule, MinioPort } from '@archinest/minio';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
export class Reports {
  constructor(private readonly storage: MinioPort) {}

  async save(file: string): Promise<string> {
    if (!(await this.storage.bucketExists('reports'))) await this.storage.makeBucket('reports');
    await this.storage.putObject('reports', 'latest.pdf', file);
    return this.storage.presignedGetObject('reports', 'latest.pdf');
  }
}

@Module({ imports: [MinioModule.forRoot({ config: new MinioConfigSection() })], providers: [Reports] })
export class AppModule {}
```

Settings are in `MinioConfigSection` of `@archinest/core`, with environment names `MINIO__FIELD`.

Documentation: https://github.com/SyntaxArc/ArchiNest
