import 'reflect-metadata';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { rootCertificates } from 'node:tls';
import { inspect } from 'node:util';
import { BaseError, MinioConfigSection } from '@archinest/core';
import type { MinioChecksumMode } from '@archinest/core';
import { MinioAdapter } from '@archinest/minio';
import { Given, Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager, MinioTestContainer } from '../test_containers.js';
import { captureError, errorName } from '../test_helpers.js';

export function minioConfig(changes: Partial<MinioConfigSection> = {}): MinioConfigSection {
  const config = new MinioConfigSection();
  config.ENDPOINT = ContainerManager.get('minio').endpoint;
  config.ACCESS_KEY = MinioTestContainer.accessKey;
  config.SECRET_KEY = MinioTestContainer.secretKey;
  return Object.assign(config, changes);
}

function buildAdapter(world: ScenarioContext, key: string, config: MinioConfigSection): MinioAdapter {
  const adapter = new MinioAdapter(config);
  world.store(key, adapter);
  world.onCleanup(() => adapter.close());
  return adapter;
}

export function minioOf(world: ScenarioContext): MinioAdapter {
  return world.get<MinioAdapter>('minio') ?? buildAdapter(world, 'minio', minioConfig());
}

async function temporaryDirectory(world: ScenarioContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'archinest-minio-'));
  world.onCleanup(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function uploadFile(
  world: ScenarioContext,
  bucket: string,
  name: string,
  content: string,
  tags?: Record<string, string>,
): Promise<void> {
  const path = join(await temporaryDirectory(world), 'upload');
  await writeFile(path, content);
  await minioOf(world).putObject(bucket, name, path, tags);
}

async function download(world: ScenarioContext, bucket: string, name: string): Promise<string> {
  const path = join(await temporaryDirectory(world), 'download');
  await minioOf(world).getObject(bucket, name, path);
  return readFile(path, 'utf8');
}

async function capture(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  world.store('raised', await captureError(action));
}

function textOf(value: unknown): string {
  if (value === undefined) return '';
  return Buffer.isBuffer(value) ? value.toString('utf8') : (value as string);
}

function parseTags(text: string): Record<string, string> {
  return Object.fromEntries(text.split(',').map((pair) => pair.split('=', 2) as [string, string]));
}

function chunkNames(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}${String(index).padStart(4, '0')}.txt`);
}

function policyJson(bucket: string, action: string): string {
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: { AWS: '*' }, Action: [action], Resource: [`arn:aws:s3:::${bucket}/*`] }],
  });
}

Given('a configured MinIO adapter', async function (this: ScenarioContext) {
  await minioOf(this).listBuckets();
});

Given(
  'a MinIO adapter with request checksum {string}, response checksum {string} and CA bundle {string}',
  async function (this: ScenarioContext, request: string, response: string, caBundle: string) {
    let bundle = '';
    if (caBundle === 'certifi') {
      bundle = join(await temporaryDirectory(this), 'ca.pem');
      await writeFile(bundle, rootCertificates.join('\n'));
    }
    this.store('ca-bundle', bundle);
    const config = minioConfig({
      REQUEST_CHECKSUM_CALCULATION: request as MinioChecksumMode,
      RESPONSE_CHECKSUM_VALIDATION: response as MinioChecksumMode,
      CA_BUNDLE: bundle,
    });
    buildAdapter(this, 'minio', config);
  },
);

Then(
  'the S3 client should use request checksum {string} and response checksum {string}',
  async function (this: ScenarioContext, request: string, response: string) {
    const adapter = minioOf(this);
    const { config } = adapter['client'];
    assert.equal(await config.requestChecksumCalculation(), request.toUpperCase());
    assert.equal(await config.responseChecksumValidation(), response.toUpperCase());
    const bundle = this.require<string>('ca-bundle');
    const { https } = adapter['resolved'];
    assert.equal(https.rejectUnauthorized, true);
    assert.equal(textOf(https.ca), bundle === '' ? '' : await readFile(bundle, 'utf8'));
  },
);

Given(
  'a MinIO adapter with TCP keepalive {string}, user agent extra {string}, proxy {string} and client certificate {string}',
  async function (this: ScenarioContext, keepalive: string, agent: string, proxy: string, cert: string) {
    const directory = await temporaryDirectory(this);
    const certificate = join(directory, 'client.pem');
    const key = join(directory, 'client.key');
    await writeFile(certificate, 'certificate');
    await writeFile(key, 'key');
    const config = minioConfig({
      TCP_KEEPALIVE: keepalive === 'none' ? undefined : keepalive === 'true',
      TCP_KEEPALIVE_IDLE: keepalive === 'true' ? 60 : undefined,
      TCP_KEEPALIVE_INTERVAL: keepalive === 'true' ? 10 : undefined,
      TCP_KEEPALIVE_COUNT: keepalive === 'true' ? 3 : undefined,
      USER_AGENT_EXTRA: agent === 'none' ? '' : agent,
      CLIENT_CERT: cert === 'none' ? '' : certificate,
      CLIENT_KEY: cert === 'pair' ? key : '',
    });
    if (proxy !== 'none') config.PROXIES = { http: proxy, https: proxy };
    this.store('client-config', config);
    buildAdapter(this, 'minio', config);
  },
);

Then('the S3 client should use the configured client options', async function (this: ScenarioContext) {
  const expected = this.require<MinioConfigSection>('client-config');
  const adapter = minioOf(this);
  const handler = adapter['client'].config.requestHandler;
  const resolved = await (
    handler as unknown as { configProvider: Promise<{ httpAgentProvider: () => Promise<object>; httpsAgent: object }> }
  ).configProvider;
  const settings = { httpAgent: await resolved.httpAgentProvider(), httpsAgent: resolved.httpsAgent };
  const proxyOf = (agent: object): string => (agent as { proxy?: URL }).proxy?.origin ?? '';
  assert.equal(proxyOf(settings.httpAgent), expected.PROXIES.http);
  assert.equal(proxyOf(settings.httpsAgent), expected.PROXIES.https);
  const delays = [settings.httpAgent, settings.httpsAgent].map((agent) => (agent as { keepAliveMsecs?: number }).keepAliveMsecs);
  assert.deepEqual(delays, expected.TCP_KEEPALIVE === true ? [60_000, 60_000] : [1000, 1000]);
  const freeListeners = (settings.httpsAgent as unknown as { listenerCount(event: string): number }).listenerCount('free');
  const plain = expected.PROXIES.https === '';
  if (plain) assert.equal(freeListeners > 1, expected.TCP_KEEPALIVE === true);
  if (plain && expected.TCP_KEEPALIVE === true) {
    const probes: unknown[][] = [];
    const listeners = (settings.httpsAgent as unknown as { listeners(event: string): ((socket: object) => void)[] }).listeners('free');
    listeners.at(-1)?.({ setKeepAlive: (...args: unknown[]) => probes.push(args) });
    assert.deepEqual(probes, [[true, 60_000, 10_000, 3]]);
  }
  if (expected.USER_AGENT_EXTRA !== '') {
    assert.ok(JSON.stringify(adapter['client'].config.customUserAgent).includes(expected.USER_AGENT_EXTRA));
  }
  const { https } = adapter['resolved'];
  assert.equal(textOf(https.cert), expected.CLIENT_CERT === '' ? '' : 'certificate');
  assert.equal(textOf(https.key), expected.CLIENT_KEY === '' ? '' : 'key');
});

When('I create a MinIO adapter with profile {string}', async function (this: ScenarioContext, profile: string) {
  this.store(
    'creation-error',
    await captureError(async () => {
      const adapter = buildAdapter(this, 'minio', minioConfig({ PROFILE_NAME: profile }));
      await adapter.connect();
    }),
  );
});

Then('the adapter creation should fail with {word}', function (this: ScenarioContext, name: string) {
  assert.equal(errorName(this.get('creation-error')), name);
});

Given('a bucket named {string} exists', async function (this: ScenarioContext, bucket: string) {
  if (!(await minioOf(this).bucketExists(bucket))) await minioOf(this).makeBucket(bucket);
});

Given(
  'an object {string} exists with content {string} in bucket {string}',
  async function (this: ScenarioContext, name: string, content: string, bucket: string) {
    await uploadFile(this, bucket, name, content);
  },
);

When('I create a bucket named {string}', async function (this: ScenarioContext, bucket: string) {
  if (!(await minioOf(this).bucketExists(bucket))) await minioOf(this).makeBucket(bucket);
});

When(
  'I upload a file {string} with content {string} to bucket {string}',
  async function (this: ScenarioContext, name: string, content: string, bucket: string) {
    await uploadFile(this, bucket, name, content);
  },
);

When('I generate a presigned GET URL for {string} in {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  this.store('presigned-url', await minioOf(this).presignedGetObject(bucket, name));
});

When('I set a read-only policy on bucket {string}', async function (this: ScenarioContext, bucket: string) {
  await minioOf(this).setBucketPolicy(bucket, policyJson(bucket, 's3:GetObject'));
});

When('I delete object {string} from bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  await minioOf(this).removeObject(bucket, name);
});

When('I delete bucket {string}', async function (this: ScenarioContext, bucket: string) {
  const minio = minioOf(this);
  const leftovers = await minio.listObjects(bucket, '', { recursive: true });
  if (leftovers.length > 0) await minio.removeObjects(bucket, leftovers.map((entry) => entry.objectName));
  await minio.removeBucket(bucket);
});

When(
  'I copy object {string} from bucket {string} to {string} in the same bucket',
  async function (this: ScenarioContext, source: string, bucket: string, target: string) {
    await minioOf(this).copyObject(bucket, source, bucket, target);
  },
);

Then('the bucket {string} should exist', async function (this: ScenarioContext, bucket: string) {
  assert.equal(await minioOf(this).bucketExists(bucket), true);
});

Then('the bucket {string} should not exist', async function (this: ScenarioContext, bucket: string) {
  assert.equal(await minioOf(this).bucketExists(bucket), false);
});

Then('the bucket list should include {string}', async function (this: ScenarioContext, bucket: string) {
  const names = (await minioOf(this).listBuckets()).map((entry) => entry.name);
  assert.ok(names.includes(bucket), `bucket ${bucket} is not listed`);
});

Then('the object {string} should exist in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  const names = (await minioOf(this).listObjects(bucket)).map((entry) => entry.objectName);
  assert.ok(names.includes(name), `object ${name} is not listed in ${bucket}`);
});

Then('the object {string} should not exist in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  if (!(await minioOf(this).bucketExists(bucket))) return;
  const names = (await minioOf(this).listObjects(bucket)).map((entry) => entry.objectName);
  assert.ok(!names.includes(name), `object ${name} is still listed in ${bucket}`);
});

Then(
  'downloading {string} from {string} should return content {string}',
  async function (this: ScenarioContext, name: string, bucket: string, content: string) {
    assert.equal(await download(this, bucket, name), content);
  },
);

Then('the presigned URL should be valid', function (this: ScenarioContext) {
  assert.match(this.require<string>('presigned-url'), /^https?:\/\//);
});

Then('accessing the presigned URL should return {string}', async function (this: ScenarioContext, content: string) {
  const response = await fetch(this.require<string>('presigned-url'));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), content);
});

Then('the bucket policy for {string} should be read-only', async function (this: ScenarioContext, bucket: string) {
  const { policy } = await minioOf(this).getBucketPolicy(bucket);
  assert.ok(policy.includes('s3:GetObject'));
  assert.ok(!policy.includes('s3:PutObject'));
});

When(
  /^I upload (the bytes|a binary stream) "([^"]*)" as "([^"]*)" to bucket "([^"]*)"$/,
  async function (this: ScenarioContext, kind: string, content: string, name: string, bucket: string) {
    const raw = Buffer.from(content);
    const contentType = 'text/plain; charset=utf-8';
    const data = kind === 'a binary stream' ? Readable.from([raw]) : raw;
    await minioOf(this).putObjectStream(bucket, name, data, { length: raw.length, contentType });
  },
);

Then(
  'the streaming download of {string} from {string} should return {string}',
  async function (this: ScenarioContext, name: string, bucket: string, content: string) {
    assert.equal((await minioOf(this).getObjectStream(bucket, name)).toString('utf8'), content);
  },
);

When(
  'I stream download {string} from {string} with max bytes {int}',
  async function (this: ScenarioContext, name: string, bucket: string, maxBytes: number) {
    this.store('streamed', undefined);
    await capture(this, async () => {
      this.store('streamed', await minioOf(this).getObjectStream(bucket, name, { maxBytes }));
    });
  },
);

Then('the downloaded stream content should be {string}', function (this: ScenarioContext, content: string) {
  assert.equal(this.require<Buffer>('streamed').toString('utf8'), content);
});

When(
  'I upload a tagged file {string} with content {string} and tags {string} to bucket {string}',
  async function (this: ScenarioContext, name: string, content: string, tags: string, bucket: string) {
    await uploadFile(this, bucket, name, content, parseTags(tags));
  },
);

When(
  'I set tags {string} on object {string} in bucket {string}',
  async function (this: ScenarioContext, tags: string, name: string, bucket: string) {
    await minioOf(this).setObjectTags(bucket, name, parseTags(tags));
  },
);

Then(
  'the tags on object {string} in bucket {string} should include {string} with value {string}',
  async function (this: ScenarioContext, name: string, bucket: string, key: string, value: string) {
    assert.equal((await minioOf(this).getObjectTags(bucket, name))[key], value);
  },
);

When(
  'I set a lifecycle rule on {string} with id {string} expiring after {int} days with prefix {string}',
  async function (this: ScenarioContext, bucket: string, id: string, days: number, prefix: string) {
    await minioOf(this).setBucketLifecycle(bucket, [
      { ID: id, Status: 'Enabled', Filter: { Prefix: prefix }, Expiration: { Days: days } },
    ]);
  },
);

Then('the lifecycle for {string} should have a rule with id {string}', async function (this: ScenarioContext, bucket: string, id: string) {
  const ids = (await minioOf(this).getBucketLifecycle(bucket)).map((rule) => rule.ID);
  assert.ok(ids.includes(id), `rule ${id} is missing: ${ids.join(', ')}`);
});

When('I delete the lifecycle configuration from {string}', async function (this: ScenarioContext, bucket: string) {
  await minioOf(this).deleteBucketLifecycle(bucket);
});

Then('the lifecycle for {string} should be empty', async function (this: ScenarioContext, bucket: string) {
  assert.deepEqual(await minioOf(this).getBucketLifecycle(bucket), []);
});

Then('object {string} should exist in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  assert.equal(await minioOf(this).objectExists(bucket, name), true);
});

Then('object {string} should not exist in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  assert.equal(await minioOf(this).objectExists(bucket, name), false);
});

When('I remove all tags from object {string} in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  await minioOf(this).removeObjectTags(bucket, name);
});

Then('object {string} in bucket {string} should have no tags', async function (this: ScenarioContext, name: string, bucket: string) {
  assert.deepEqual(await minioOf(this).getObjectTags(bucket, name), {});
});

When('I batch delete objects {string} from bucket {string}', async function (this: ScenarioContext, names: string, bucket: string) {
  await minioOf(this).removeObjects(bucket, names.split(',').map((name) => name.trim()));
});

Given(
  '{int} objects named {string} exist in bucket {string}',
  { timeout: 240_000 },
  async function (this: ScenarioContext, count: number, prefix: string, bucket: string) {
    const names = chunkNames(prefix, count);
    for (let start = 0; start < names.length; start += 25) {
      await Promise.all(
        names.slice(start, start + 25).map((name) => minioOf(this).putObjectStream(bucket, name, Buffer.from('x'))),
      );
    }
  },
);

When(
  'I batch delete {int} objects named {string} from bucket {string}',
  async function (this: ScenarioContext, count: number, prefix: string, bucket: string) {
    await minioOf(this).removeObjects(bucket, chunkNames(prefix, count));
  },
);

When(
  'I batch delete {string} from bucket {string} while storage reports failures',
  async function (this: ScenarioContext, names: string, bucket: string) {
    const keys = names.split(',');
    const client = minioOf(this)['client'];
    client.send = (async () => ({
      Errors: [{ Key: keys.at(-1), Code: 'AccessDenied', Message: 'denied' }],
    })) as unknown as typeof client.send;
    await capture(this, () => minioOf(this).removeObjects(bucket, keys));
  },
);

Then('the raised error should list failed key {string}', function (this: ScenarioContext, key: string) {
  const error = this.get<unknown>('raised');
  assert.ok(error instanceof BaseError);
  const failed = error.details?.['failedKeys'];
  assert.ok(Array.isArray(failed) && failed.includes(key));
});

When('I enable versioning on bucket {string}', async function (this: ScenarioContext, bucket: string) {
  await minioOf(this).setBucketVersioning(bucket, { enabled: true });
});

Then('versioning on bucket {string} should be enabled', async function (this: ScenarioContext, bucket: string) {
  assert.equal(await minioOf(this).getBucketVersioning(bucket), 'Enabled');
});

async function versionsOf(world: ScenarioContext, bucket: string, name: string) {
  const versions = await minioOf(world).listObjectVersions(bucket, name);
  return versions.filter((version) => version.objectName === name && !version.isDeleteMarker);
}

Then(
  'bucket {string} should have at least {int} versions of object {string}',
  async function (this: ScenarioContext, bucket: string, count: number, name: string) {
    assert.ok((await versionsOf(this, bucket, name)).length >= count);
  },
);

When(
  'I permanently delete the oldest version of {string} in bucket {string}',
  async function (this: ScenarioContext, name: string, bucket: string) {
    const versions = await versionsOf(this, bucket, name);
    const [oldest] = versions
      .filter((version) => !version.isLatest)
      .sort((a, b) => (a.lastModified?.getTime() ?? 0) - (b.lastModified?.getTime() ?? 0));
    assert.ok(oldest !== undefined, 'there is no older version to delete');
    await minioOf(this).removeObjectVersion(bucket, name, oldest.versionId);
  },
);

When('I stat object {string} in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  this.store('stat', await minioOf(this).statObject(bucket, name));
});

Then('the object stats should show size {int} and a non-empty etag', function (this: ScenarioContext, size: number) {
  const stat = this.require<{ size: number; etag: string; lastModified: Date | undefined }>('stat');
  assert.equal(stat.size, size);
  assert.notEqual(stat.etag, '');
  assert.ok(stat.lastModified instanceof Date);
});

When(
  /^I list objects in bucket "([^"]*)" with prefix "([^"]*)" (recursively|non-recursively)$/,
  async function (this: ScenarioContext, bucket: string, prefix: string, mode: string) {
    const objects = await minioOf(this).listObjects(bucket, prefix, { recursive: mode === 'recursively' });
    this.store('listed', objects.map((entry) => entry.objectName).sort());
  },
);

When('I list the top level of bucket {string}', async function (this: ScenarioContext, bucket: string) {
  this.store('listed', (await minioOf(this).listObjects(bucket)).map((entry) => entry.objectName).sort());
});

Then('the listed object names should be {string}', function (this: ScenarioContext, names: string) {
  assert.deepEqual(this.require<string[]>('listed'), names.split(',').sort());
});

Then('no object names should be listed', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('listed'), []);
});

When('I generate a presigned PUT URL for {string} in {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  this.store('presigned-put-url', await minioOf(this).presignedPutObject(bucket, name));
});

When('I upload {string} to the presigned PUT URL', async function (this: ScenarioContext, content: string) {
  const response = await fetch(this.require<string>('presigned-put-url'), { method: 'PUT', body: content });
  assert.equal(response.status, 200, await response.text());
});

When('I stat missing object {string} in bucket {string}', async function (this: ScenarioContext, name: string, bucket: string) {
  await capture(this, () => minioOf(this).statObject(bucket, name));
});

When('I list objects in missing bucket {string}', async function (this: ScenarioContext, bucket: string) {
  await capture(this, () => minioOf(this).listObjects(bucket));
});

When('I create bucket {string} again', async function (this: ScenarioContext, bucket: string) {
  await capture(this, () => minioOf(this).makeBucket(bucket));
});

const CLIENT_FAILURES: Readonly<Record<string, { name?: string; code?: string }>> = {
  ReadTimeoutError: { name: 'TimeoutError' },
  ConnectTimeoutError: { name: 'TimeoutError' },
  ConnectionClosedError: { code: 'ECONNRESET' },
};

When('I check bucket existence while the S3 client raises botocore {string}', async function (this: ScenarioContext, raised: string) {
  const client = minioOf(this)['client'];
  client.send = (async () => {
    throw Object.assign(new Error('transport failure'), CLIENT_FAILURES[raised]);
  }) as unknown as typeof client.send;
  await capture(this, () => minioOf(this).bucketExists('errors-bucket'));
});

When('I check existence of an object with an empty bucket name', async function (this: ScenarioContext) {
  await capture(this, () => minioOf(this).objectExists('', 'any.txt'));
});

When(/^I generate a presigned (GET|PUT) URL with expiry (-?\d+)$/, async function (this: ScenarioContext, kind: string, expires: string) {
  const minio = minioOf(this);
  await capture(this, () =>
    kind === 'GET'
      ? minio.presignedGetObject('errors-bucket', 'expiry.txt', Number(expires))
      : minio.presignedPutObject('errors-bucket', 'expiry.txt', Number(expires)),
  );
});

Then('the MinIO call should raise {word}', function (this: ScenarioContext, name: string) {
  const error = this.get<unknown>('raised');
  if (name === 'NoError') assert.equal(error, undefined);
  else assert.equal(errorName(error), name);
});

Then('the MinIO error resource type should be {string}', function (this: ScenarioContext, resourceType: string) {
  const error = this.get<unknown>('raised');
  assert.ok(error instanceof BaseError);
  assert.equal(error.details?.['resourceType'], resourceType);
});

Given('a MinIO adapter whose endpoint is written as {string}', async function (this: ScenarioContext, endpoint: string) {
  this.store(
    'creation-error',
    await captureError(() => buildAdapter(this, 'minio', minioConfig({ ENDPOINT: endpoint }))),
  );
});

Then('the S3 client endpoint should be {string}', async function (this: ScenarioContext, expected: string) {
  if (expected === 'invalid') {
    assert.equal(errorName(this.get('creation-error')), 'InvalidArgumentError');
    return;
  }
  const endpoint = await (minioOf(this)['client'].config.endpoint as () => Promise<{ protocol: string; hostname: string; port?: number }>)();
  assert.equal(`${endpoint.protocol}//${endpoint.hostname}:${endpoint.port}`, expected);
});

Then('the MinIO configuration repr should not contain any credential', function () {
  const config = minioConfig({ ACCESS_KEY: 'ak-visible', SECRET_KEY: 'sk-visible', SESSION_TOKEN: 'st-visible' });
  const text = `${inspect(config)} ${JSON.stringify(config)}`;
  for (const secret of ['ak-visible', 'sk-visible', 'st-visible']) {
    assert.ok(!text.includes(secret), `${secret} leaked`);
  }
});

When('I clear all adapter caches', function (this: ScenarioContext) {
  minioOf(this).clearAllCaches();
});

Given('a second MinIO adapter has cached that bucket {string} is missing', async function (this: ScenarioContext, bucket: string) {
  const second = buildAdapter(this, 'second-minio', minioConfig());
  assert.equal(await second.bucketExists(bucket), false);
});

Then(
  'the second MinIO adapter should still serve bucket {string} as missing from its own cache',
  async function (this: ScenarioContext, bucket: string) {
    assert.equal(await this.require<MinioAdapter>('second-minio').bucketExists(bucket), false);
  },
);

When('I clear all caches of the second MinIO adapter', function (this: ScenarioContext) {
  this.require<MinioAdapter>('second-minio').clearAllCaches();
});

Then('the second MinIO adapter should report bucket {string} exists', async function (this: ScenarioContext, bucket: string) {
  assert.equal(await this.require<MinioAdapter>('second-minio').bucketExists(bucket), true);
});

When(/^I read the (policy|versioning) of bucket "([^"]*)"$/, async function (this: ScenarioContext, setting: string, bucket: string) {
  const minio = minioOf(this);
  if (setting === 'policy') {
    await minio.setBucketPolicy(bucket, policyJson(bucket, 's3:GetObject'));
    assert.ok((await minio.getBucketPolicy(bucket)).policy.includes('s3:GetObject'));
  } else {
    await minio.getBucketVersioning(bucket);
  }
});

When(
  /^I change the (policy|versioning) of bucket "([^"]*)" to "([^"]*)"$/,
  async function (this: ScenarioContext, setting: string, bucket: string, value: string) {
    const minio = minioOf(this);
    if (setting === 'policy') await minio.setBucketPolicy(bucket, policyJson(bucket, value));
    else await minio.setBucketVersioning(bucket, { enabled: value === 'Enabled' });
  },
);

Then(
  /^the (policy|versioning) of bucket "([^"]*)" should be "([^"]*)"$/,
  async function (this: ScenarioContext, setting: string, bucket: string, expected: string) {
    const minio = minioOf(this);
    if (setting === 'versioning') {
      assert.equal(await minio.getBucketVersioning(bucket), expected);
      return;
    }
    const { policy } = await minio.getBucketPolicy(bucket);
    assert.ok(policy.includes(expected) && !policy.includes('s3:GetObject'), `stale policy: ${policy}`);
  },
);

async function readCached(world: ScenarioContext, kind: string, bucket: string): Promise<unknown> {
  const minio = minioOf(world);
  if (kind === 'object list') return minio.listObjects(bucket);
  if (kind === 'bucket list') return minio.listBuckets();
  return minio.statObject(bucket, 'c.txt');
}

When(
  /^I read the cached (object list|bucket list|object stat) of bucket "([^"]*)" and mutate the result$/,
  async function (this: ScenarioContext, kind: string, bucket: string) {
    const first = await readCached(this, kind, bucket);
    this.store('snapshot', JSON.stringify(first));
    if (Array.isArray(first)) first.length = 0;
    else (first as { size: number }).size = -1;
  },
);

Then(
  /^reading the (object list|bucket list|object stat) of bucket "([^"]*)" again should show the original data$/,
  async function (this: ScenarioContext, kind: string, bucket: string) {
    const snapshot = this.require<string>('snapshot');
    assert.equal(JSON.stringify(await readCached(this, kind, bucket)), snapshot);
    assert.notEqual(snapshot, '[]');
  },
);

Then('a MinIO configuration with an access key and no secret key should be rejected', function () {
  const config = new MinioConfigSection();
  config.ACCESS_KEY = 'access';
  assert.ok(config.validate().length > 0);
});
