import { describe, expect, it } from 'vitest';
import { ConnectionTimeoutError, InternalError, InvalidArgumentError, MinioConfigSection, NetworkError, NotFoundError, PermissionDeniedError, ResourceExhaustedError, StorageError, loadEnv } from '@archinest/core';
import { Readable } from 'node:stream';
import { resolveEndpoint } from '../internal/client.js';
import { toMinioError } from '../internal/error-mapping.js';
import { copyRanges, copySource, readBody } from '../internal/transfers.js';
import { MinioAdapter } from './minio.adapter.js';

function config(changes: Partial<MinioConfigSection> = {}): MinioConfigSection {
  return Object.assign(new MinioConfigSection(), { ENDPOINT: 'localhost:9000', ...changes });
}

function failure(name: string, status?: number, code?: string): Error {
  const error = Object.assign(new Error(name), { code, $metadata: { httpStatusCode: status } });
  error.name = name;
  return error;
}

describe('resolveEndpoint', () => {
  it.each([
    ['host:9000', {}, 'http://host:9000'],
    ['host:9000', { SECURE: true }, 'https://host:9000'],
    ['host:9000', { SECURE: true, USE_SSL: false }, 'http://host:9000'],
    ['https://host:9000/', {}, 'https://host:9000'],
    ['http://host:9000', { SECURE: true }, 'http://host:9000'],
  ])('resolves %s with %j', (endpoint, changes, expected) => {
    expect(resolveEndpoint(config({ ENDPOINT: endpoint, ...changes }))).toBe(expected);
  });

  it.each(['', 'ftp://host:9000', 'http://'])('rejects "%s"', (endpoint) => {
    expect(() => resolveEndpoint(config({ ENDPOINT: endpoint }))).toThrow(InvalidArgumentError);
  });
});

describe('toMinioError', () => {
  it.each([
    [failure('NoSuchBucket', 404), 'listObjects', NotFoundError],
    [failure('NotFound', 404), 'statObject', NotFoundError],
    [failure('AccessDenied', 403), 'getObject', PermissionDeniedError],
    [failure('InternalError', 500), 'getObject', StorageError],
    [failure('TimeoutError'), 'getObject', ConnectionTimeoutError],
    [failure('Error', undefined, 'ECONNREFUSED'), 'getObject', NetworkError],
    [failure('CredentialsProviderError'), 'getObject', InternalError],
  ])('maps %s', (error, operation, expected) => {
    expect(toMinioError(error, operation)).toBeInstanceOf(expected);
  });

  it('tells a missing object from a missing bucket', () => {
    expect(toMinioError(failure('NotFound', 404), 'statObject').details).toEqual({ resourceType: 'object' });
    expect(toMinioError(failure('NotFound', 404), 'removeBucket').details).toEqual({ resourceType: 'bucket' });
  });
});

describe('transfers', () => {
  it('encodes a copy source without losing the folders', () => {
    expect(copySource('bucket', 'a/tricky?versionId=1 +.txt')).toBe('bucket/a/tricky%3FversionId%3D1%20%2B.txt');
  });

  it('splits a large copy into ranges', () => {
    expect(copyRanges(25, 10)).toEqual(['bytes=0-9', 'bytes=10-19', 'bytes=20-24']);
  });

  it('refuses a body larger than the limit even without a length', async () => {
    await expect(readBody(Readable.from([Buffer.alloc(6)]), undefined, 5)).rejects.toBeInstanceOf(ResourceExhaustedError);
    await expect(readBody(Readable.from([Buffer.alloc(5)]), 5, 5)).resolves.toHaveLength(5);
  });
});

describe('MinioAdapter', () => {
  it('validates arguments before talking to the server', async () => {
    const adapter = new MinioAdapter(config());
    await expect(adapter.objectExists('', 'x')).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(adapter.presignedGetObject('b', 'o', 604_801)).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(adapter.removeObjects('b', [])).rejects.toBeInstanceOf(InvalidArgumentError);
    await expect(adapter.getObjectStream('b', 'o', { maxBytes: 0 })).rejects.toBeInstanceOf(InvalidArgumentError);
    await adapter.close();
  });

  it('rejects an unknown profile on connect', async () => {
    const adapter = new MinioAdapter(config({ PROFILE_NAME: 'no-such-profile' }));
    await expect(adapter.connect()).rejects.toBeInstanceOf(InternalError);
    await adapter.close();
  });

  it('reads the optional booleans and proxies from the environment and hides secrets', () => {
    const loaded = loadEnv(
      { MINIO: new MinioConfigSection() },
      { MINIO__USE_SSL: 'true', MINIO__TCP_KEEPALIVE: 'false', MINIO__PROXIES__https: 'http://user:secret@proxy', MINIO__ACCESS_KEY: 'access', MINIO__SECRET_KEY: 'secret' },
    ).MINIO;
    expect([loaded.USE_SSL, loaded.TCP_KEEPALIVE, loaded.PROXIES.https]).toEqual([true, false, 'http://user:secret@proxy']);
    expect(JSON.stringify(loaded)).not.toContain('secret');
  });

  it('reads the keepalive probe settings and rejects values below one', () => {
    const environment = { MINIO__TCP_KEEPALIVE_IDLE: '60', MINIO__TCP_KEEPALIVE_INTERVAL: '10', MINIO__TCP_KEEPALIVE_COUNT: '3' };
    const loaded = loadEnv({ MINIO: new MinioConfigSection() }, environment).MINIO;
    expect([loaded.TCP_KEEPALIVE_IDLE, loaded.TCP_KEEPALIVE_INTERVAL, loaded.TCP_KEEPALIVE_COUNT]).toEqual([60, 10, 3]);
    const unset = new MinioConfigSection();
    expect([unset.TCP_KEEPALIVE_IDLE, unset.TCP_KEEPALIVE_INTERVAL, unset.TCP_KEEPALIVE_COUNT]).toEqual([undefined, undefined, undefined]);
    expect(() => loadEnv({ MINIO: new MinioConfigSection() }, { MINIO__TCP_KEEPALIVE_COUNT: '0' })).toThrow(
      'MINIO__TCP_KEEPALIVE_COUNT must be an integer of at least 1',
    );
  });
});
