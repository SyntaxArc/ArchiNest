<!-- Generated from docs/tutorials/adapters/minio.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/minio

`@archinest/minio` provides `MinioPort` and `MinioAdapter` for MinIO and other S3-compatible servers. It is built on
the AWS SDK for JavaScript.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/minio/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/minio/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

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
| `ACCESS_KEY`, `SECRET_KEY`, `SESSION_TOKEN` | empty | Set both keys or neither. Without them the AWS credential chain is used |
| `REGION` | empty | Falls back to `AWS_REGION`, the AWS profile and `us-east-1` |
| `ADDRESSING_STYLE` | `auto` | `path`, `virtual`, or `auto`: virtual hosts for AWS and path style elsewhere |
| `CONNECT_TIMEOUT`, `READ_TIMEOUT` | `60`, `60` | Seconds |
| `RETRIES_MAX_ATTEMPTS`, `RETRIES_MODE` | `3`, `standard` | Retries after the first attempt |
| `MAX_POOL_CONNECTIONS` | `10` | HTTP connections |
| `TCP_KEEPALIVE` | unset | `true` applies the three settings below. Node.js probes its connections in either case |
| `TCP_KEEPALIVE_IDLE`, `TCP_KEEPALIVE_INTERVAL`, `TCP_KEEPALIVE_COUNT` | unset | Idle seconds before the first probe, seconds between probes, and unanswered probes before the connection is dropped. Each is a positive integer. Unset leaves the values of Node.js: one second, one second and ten probes. The idle time applies from the moment a connection opens. The interval and the count need Node 24.19 or later, and apply while a connection waits in the pool |
| `VERIFY_SSL`, `CA_BUNDLE` | `true`, empty | Server certificate checks. `AWS_CA_BUNDLE` is used when `CA_BUNDLE` is empty |
| `CLIENT_CERT`, `CLIENT_KEY` | empty | Mutual TLS |

`PROFILE_NAME` picks an AWS credential profile. `PROXIES` and `PROXIES_CONFIG` configure a proxy; without them the
adapter follows `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY`. `REQUEST_CHECKSUM_CALCULATION`,
`RESPONSE_CHECKSUM_VALIDATION`, `SIGNATURE_VERSION` and `USER_AGENT_EXTRA` are described in
[`MinioConfigSection`](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.MinioConfigSection).

> **Warning**
>
> A plain HTTP endpoint that is not local sends the credentials in clear text. The adapter logs a warning.

## Module wiring

`src/app.module.ts`

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { BaseConfig, ConfigModule } from '@archinest/core';
import { MinioModule } from '@archinest/minio';

export class AppConfig extends BaseConfig {}

@Module({ imports: [ConfigModule.forRoot(AppConfig), MinioModule] })
export class AppModule {}
```

The module reads `MINIO` from the global configuration and is global. Inject `MinioPort` or `MinioAdapter`. For a second
server, pass another section: `MinioModule.forRoot({ config })`.

## Buckets and objects

`src/logics/document/document.logic.ts`

```ts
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

> **Warning**
>
> After a client uploads with a presigned URL, `objectExists` can still answer `false`. Call `clearAllCaches()`
> before you check.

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

`src/test-module.ts`

```ts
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

- [Testing strategy](https://syntaxarc.github.io/ArchiNest/tutorials/testing_strategy/)
- [MinIO API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/minio/#minio.MinioAdapter)

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
