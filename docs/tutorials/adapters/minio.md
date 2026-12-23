---
title: MinIO
description: Store objects in MinIO or another S3-compatible server with the ArchiNest MinIO adapter.
---

# MinIO

`@archinest/minio` provides `MinioPort` and `MinioAdapter` for MinIO and other S3-compatible servers. It is built on
the AWS SDK for JavaScript.

## Installation

```bash
npm install @archinest/minio @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

## Configuration

The `MINIO` section reads `MINIO__*` variables.

```bash
MINIO__ENDPOINT=https://storage.example.com
MINIO__ACCESS_KEY=app
MINIO__SECRET_KEY=change-me
```

| Field | Default | Meaning |
| --- | --- | --- |
| `ENDPOINT` | empty | Required. A URL, or `host:port` |
| `SECURE`, `USE_SSL` | `false`, unset | Use TLS for an endpoint without a scheme. `USE_SSL` wins |
| `REGION` | empty | `us-east-1` is used when empty |
| `ADDRESSING_STYLE` | `auto` | Path style unless `virtual` |
| `CONNECT_TIMEOUT`, `READ_TIMEOUT` | `60`, `60` | Seconds |
| `RETRIES_MAX_ATTEMPTS`, `RETRIES_MODE` | `3`, `standard` | Retries after the first attempt |
| `MAX_POOL_CONNECTIONS` | `10` | HTTP connections |
| `VERIFY_SSL`, `CA_BUNDLE` | `true`, empty | Server certificate checks |
| `CLIENT_CERT`, `CLIENT_KEY` | empty | Mutual TLS |

`PROXIES` and `PROFILE_NAME` configure a proxy and an AWS credential profile. See
[`MinioConfigSection`](../../api_reference/configs.md#core.MinioConfigSection).

!!! warning
    A plain HTTP endpoint that is not local sends the credentials in clear text. The adapter logs a warning.

## Module wiring

```ts title="src/minio-setup.ts"
import { MinioConfigSection } from '@archinest/core';
import { MinioModule } from '@archinest/minio';

const config = new MinioConfigSection();
config.ENDPOINT = 'localhost:9000';

export const minioModule = MinioModule.forRoot({ config });
```

In a service, pass `config.MINIO`.

## Buckets and objects

```ts title="src/logics/document/document.logic.ts"
import { Injectable } from '@nestjs/common';
import { MinioPort } from '@archinest/minio';

@Injectable()
export class DocumentLogic {
  constructor(private readonly storage: MinioPort) {}

  async save(id: string, content: Buffer): Promise<void> {
    if (!(await this.storage.bucketExists('documents'))) await this.storage.makeBucket('documents');
    await this.storage.putObjectStream('documents', `${id}.pdf`, content, {
      contentType: 'application/pdf',
      tags: { source: 'upload' },
    });
  }

  load(id: string): Promise<Buffer> {
    return this.storage.getObjectStream('documents', `${id}.pdf`, { maxBytes: 10 * 1024 * 1024 });
  }
}
```

- `putObject` and `getObject` work with file paths. A download is written to a temporary file and then renamed.
- `putObjectStream` takes a `Uint8Array` or a `Readable`. A stream without `options.length` is uploaded in parts.
- `getObjectStream` returns a `Buffer`, not a stream. Set `maxBytes` to limit memory.
- `removeObjects` deletes in batches of 1000 and throws `StorageError` with the keys that failed.
- `copyObject` also copies objects larger than 5 GiB.
- `listObjects(bucket, prefix, { recursive: true })` lists all keys. Without `recursive` it returns one level.

## Presigned URLs

A presigned URL lets a client download or upload without your credentials. The expiry is in seconds, 3600 by
default and at most 604800.

```ts
import { MinioPort } from '@archinest/minio';

export function uploadUrl(storage: MinioPort, id: string): Promise<string> {
  return storage.presignedPutObject('documents', `${id}.pdf`, 900);
}
```

## Cached reads

The adapter caches `bucketExists`, `listBuckets`, `objectExists`, `listObjects`, `statObject`, `getBucketPolicy`,
`getBucketVersioning` and `listObjectVersions` in the process for 300 seconds. Its own writes clear the affected
entries. Writes made by another process or through a presigned URL do not.

!!! warning
    After a client uploads with a presigned URL, `objectExists` can still answer `false`. Call `clearAllCaches()`
    before you check.

## Tags, versioning, policies and lifecycle

```ts
import { MinioPort } from '@archinest/minio';

export async function configureBucket(storage: MinioPort): Promise<void> {
  await storage.setBucketVersioning('documents', { enabled: true });
  await storage.setBucketLifecycle('documents', [
    { ID: 'expire-tmp', Status: 'Enabled', Filter: { Prefix: 'tmp/' }, Expiration: { Days: 7 } },
  ]);
  await storage.setObjectTags('documents', 'a.pdf', { reviewed: 'yes' });
}
```

`setBucketPolicy` takes the policy as a JSON string. `listObjectVersions` returns versions and delete markers, and
`removeObjectVersion` deletes one of them.

## Error handling

| Failure | Error class |
| --- | --- |
| Missing bucket or object | `NotFoundError` |
| Bucket already exists | `AlreadyExistsError` |
| Access denied | `PermissionDeniedError` |
| Quota or `maxBytes` exceeded | `ResourceExhaustedError` |
| Timeout, network failure | `ConnectionTimeoutError`, `NetworkError` |
| Missing or invalid argument | `InvalidArgumentError` |
| Any other S3 error | `StorageError` |

The classes are in `@archinest/core`.

## Testing

There is no in-memory mock. `MinioModule.forTesting({ port })` registers your own `MinioPort`, or you can replace
the port with `overrideProvider`.

```ts title="src/test-module.ts"
import { Test } from '@nestjs/testing';
import { DocumentLogic } from './logics/document/document.logic.js';
import { MinioPort } from '@archinest/minio';

export function buildTestModule(fake: Partial<MinioPort>) {
  return Test.createTestingModule({
    providers: [DocumentLogic, { provide: MinioPort, useValue: fake }],
  }).compile();
}
```

## See also

- [Testing strategy](../testing_strategy.md)
- [MinIO API reference](../../api_reference/adapters/minio.md#minio.MinioAdapter)
