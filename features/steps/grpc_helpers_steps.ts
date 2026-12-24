import assert from 'node:assert/strict';
import { BaseError, JwtUtils, localizeError, NotFoundError } from '@archinest/core';
import type { AuthConfigSection, LanguageType } from '@archinest/core';
import {
  BaseProtobufDto,
  extractBearerTokenFromMetadata,
  GrpcClientInterceptor,
  GrpcServerInterceptor,
  invocationMetadataToDict,
  parseMethodName,
  resolveJwtAccessTokenSubFromMetadata,
} from '@archinest/grpc';
import type { ClientCallDetails, GrpcCall, GrpcMethodName, MetadataDict, ProtobufMessageType } from '@archinest/grpc';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import type { Metadata } from '@grpc/grpc-js';
import type { CallHandler } from '@nestjs/common';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { IsString } from 'class-validator';
import protobuf from 'protobufjs';
import type { Observable } from 'rxjs';
import { captureError, eventually } from '../test_helpers.js';
import { GrpcTestConfig, grpcServer, invoke, startGrpcServer, TEST_PROTO, UNARY_PATH } from '../test_grpc.js';
import type { RpcKind, RpcOutcome, TestBehaviour } from '../test_grpc.js';
import type { ScenarioContext } from '../scenario_context.js';

const OWN_SECRET = 'grpc-helpers-secret-key-of-32-characters';
const OTHER_SECRET = 'another-secret-key-that-is-long-enough!!';

function items(world: ScenarioContext): unknown[] {
  const stored = world.get<unknown[]>('grpc.items') ?? [];
  world.store('grpc.items', stored);
  return stored;
}

function authConfig(secret = OWN_SECRET): AuthConfigSection {
  return GrpcTestConfig.load({ env: { AUTH__SECRET_KEY: secret } }).AUTH;
}

function withAuthorization(world: ScenarioContext, token: string): void {
  items(world).push(['authorization', `Bearer ${token}`]);
}

Given('identifier metadata that is empty', function (this: ScenarioContext) {
  items(this);
});

Given('identifier metadata with tuple entries:', function (this: ScenarioContext, table: DataTable) {
  for (const row of table.hashes()) items(this).push([row['key'], row['value']]);
});

Given('identifier metadata with attribute entries:', function (this: ScenarioContext, table: DataTable) {
  for (const row of table.hashes()) items(this).push({ key: row['key'], value: row['value'] });
});

Given('identifier metadata with list-style pair {string} and {string}', function (this: ScenarioContext, key: string, value: string) {
  items(this).push({ 0: key, 1: value });
});

Given(
  'identifier metadata with a three-item tuple {string}, {string} and {string}',
  function (this: ScenarioContext, key: string, value: string, extra: string) {
    items(this).push([key, value, extra]);
  },
);

Given('identifier metadata with a one-item tuple {string}', function (this: ScenarioContext, item: string) {
  items(this).push([item]);
});

Given('identifier metadata with a bare string entry {string}', function (this: ScenarioContext, item: string) {
  items(this).push(item);
});

Given(
  'identifier metadata with bytes value {string} followed by invalid byte under key {string}',
  function (this: ScenarioContext, text: string, key: string) {
    items(this).push([key, Buffer.concat([Buffer.from(text), Buffer.from([0xff])])]);
  },
);

Given('identifier metadata with integer value {int} under key {string}', function (this: ScenarioContext, value: number, key: string) {
  items(this).push([key, value]);
});

Given('identifier metadata with header {string} and value {string}', function (this: ScenarioContext, header: string, value: string) {
  items(this).push([header, value]);
});

Given('identifier metadata with bytes header {string} and value {string}', function (this: ScenarioContext, header: string, value: string) {
  items(this).push([header, Buffer.from(value)]);
});

Given('identifier metadata with a valid access token for a new user', async function (this: ScenarioContext) {
  this.store('grpc.user', crypto.randomUUID());
  withAuthorization(this, await new JwtUtils(authConfig()).createAccessToken(this.require<string>('grpc.user')));
});

Given('identifier metadata with a refresh token for a new user', async function (this: ScenarioContext) {
  withAuthorization(this, await new JwtUtils(authConfig()).createRefreshToken(crypto.randomUUID()));
});

Given('identifier metadata with an expired access token for a new user', async function (this: ScenarioContext) {
  const options = { type: 'access', expiresInSeconds: 60, claims: { exp: Math.floor(Date.now() / 1000) - 60 } } as const;
  withAuthorization(this, await new JwtUtils(authConfig()).createToken(crypto.randomUUID(), options));
});

Given('identifier metadata with an access token signed with another key', async function (this: ScenarioContext) {
  this.store('grpc.user', crypto.randomUUID());
  withAuthorization(this, await new JwtUtils(authConfig(OTHER_SECRET)).createAccessToken(this.require<string>('grpc.user')));
});

When('identifier metadata is normalized', function (this: ScenarioContext) {
  this.store('grpc.normalized', invocationMetadataToDict(items(this)));
});

When('the bearer token is extracted from identifier metadata', function (this: ScenarioContext) {
  this.store('grpc.token', extractBearerTokenFromMetadata(items(this)));
});

When('the subject is resolved from identifier metadata', async function (this: ScenarioContext) {
  this.store('grpc.subject', await resolveJwtAccessTokenSubFromMetadata(items(this), authConfig()));
});

When('the subject is resolved from identifier metadata using that other key configuration', async function (this: ScenarioContext) {
  this.store('grpc.subject', await resolveJwtAccessTokenSubFromMetadata(items(this), authConfig(OTHER_SECRET)));
});

Then('the normalized identifier metadata has {int} entries', function (this: ScenarioContext, count: number) {
  assert.equal(Object.keys(this.require<MetadataDict>('grpc.normalized')).length, count);
});

Then('the normalized identifier metadata maps {string} to {string}', function (this: ScenarioContext, key: string, value: string) {
  assert.equal(this.require<MetadataDict>('grpc.normalized')[key], value);
});

Then('the extracted identifier bearer token is {string}', function (this: ScenarioContext, token: string) {
  assert.equal(this.get('grpc.token'), token);
});

Then('no identifier bearer token is extracted', function (this: ScenarioContext) {
  assert.equal(this.get('grpc.token'), undefined);
});

Then('the resolved identifier subject is the user UUID', function (this: ScenarioContext) {
  assert.equal(this.get('grpc.subject'), this.require('grpc.user'));
});

Then('no identifier subject is resolved', function (this: ScenarioContext) {
  assert.equal(this.get('grpc.subject'), undefined);
});

class RecordingInterceptor extends GrpcClientInterceptor {
  details: ClientCallDetails | undefined;

  intercept(details: ClientCallDetails): ClientCallDetails {
    this.details = details;
    return details;
  }
}

class AddingInterceptor extends GrpcClientInterceptor {
  constructor(
    private readonly key: string,
    private readonly value: string,
  ) {
    super();
  }

  intercept(details: ClientCallDetails): ClientCallDetails {
    const metadata = details.metadata.clone();
    metadata.set(this.key, this.value);
    return { ...details, metadata };
  }
}

function recordingBehaviour(world: ScenarioContext): TestBehaviour {
  return {
    unary: (request, metadata: Metadata) => {
      world.store('grpc.received', metadata.getMap());
      return { data: request.data };
    },
  };
}

class MetadataRecorder extends GrpcServerInterceptor {
  constructor(private readonly record: (call: GrpcCall, method: GrpcMethodName) => void) {
    super();
  }

  protected interceptCall(call: GrpcCall, next: CallHandler, method: GrpcMethodName): Observable<unknown> {
    this.record(call, method);
    return next.handle();
  }
}

function recordingServer(world: ScenarioContext): MetadataRecorder {
  return new MetadataRecorder((call, method) => {
    world.store('grpc.received', call.metadata.getMap());
    world.store('grpc.receivedData', (call.data as { data?: string }).data);
    world.store('grpc.method', method);
  });
}

Given('a running gRPC test server', async function (this: ScenarioContext) {
  await startGrpcServer(this, { behaviour: recordingBehaviour(this), interceptors: [recordingServer(this)] });
});

Given('a gRPC test server whose unary method fails with {string}', async function (this: ScenarioContext, name: string) {
  assert.equal(name, 'NotFoundError');
  await startGrpcServer(this, {
    behaviour: {
      unary: () => {
        throw new NotFoundError();
      },
    },
  });
});

Given('a recording client interceptor', function (this: ScenarioContext) {
  this.store('grpc.interceptor', new RecordingInterceptor());
});

Given('a client interceptor adding {string} with {string}', function (this: ScenarioContext, key: string, value: string) {
  this.store('grpc.interceptor', new AddingInterceptor(key, value));
});

When(
  'a {string} call with request {string} and metadata {string} is intercepted',
  async function (this: ScenarioContext, kind: RpcKind, data: string, pair: string) {
    const [key = '', value = ''] = pair.split('=');
    const interceptor = this.require<GrpcClientInterceptor>('grpc.interceptor').asInterceptor();
    const outcome = await invoke(grpcServer(this).url, kind, {
      data,
      metadata: { [key]: value },
      interceptors: [interceptor],
    });
    this.store('grpc.outcome', outcome);
  },
);

function outcomeOf(world: ScenarioContext): RpcOutcome {
  return world.require<RpcOutcome>('grpc.outcome');
}

function received(world: ScenarioContext): Record<string, unknown> {
  return world.require<Record<string, unknown>>('grpc.received');
}

Then(
  'the recorded call details report the unary method, a timeout within {int} seconds and metadata {string}',
  function (this: ScenarioContext, seconds: number, pair: string) {
    const details = this.require<RecordingInterceptor>('grpc.interceptor').details;
    const [key = '', value = ''] = pair.split('=');
    assert.equal(details?.method, UNARY_PATH);
    assert.ok(details.timeoutSeconds === undefined || (details.timeoutSeconds > 0 && details.timeoutSeconds <= seconds));
    assert.deepEqual(details.metadata.get(key), [value]);
  },
);

Then(
  'the server received request {string} with client metadata {string} set to {string}',
  function (this: ScenarioContext, data: string, key: string, value: string) {
    assert.equal(received(this)[key], value);
    const outcome = outcomeOf(this);
    assert.equal(outcome.error, undefined);
    assert.equal(outcome.messages.join(','), data);
  },
);

Then('the server received no client metadata {string}', function (this: ScenarioContext, key: string) {
  assert.equal(received(this)[key], undefined);
});

Then('the intercepted call returned {string}', function (this: ScenarioContext, data: string) {
  assert.equal(outcomeOf(this).error, undefined);
  assert.equal(outcomeOf(this).messages.join(','), data);
});

Then('the intercepted call failed with status {word}', function (this: ScenarioContext, name: keyof typeof status) {
  assert.equal(outcomeOf(this).error?.code, status[name]);
});

When('the gRPC method name {string} is parsed', function (this: ScenarioContext, path: string) {
  this.store('grpc.method', parseMethodName(path));
});

Then(
  'the parsed gRPC method has package {string}, service {string} and method {string}',
  function (this: ScenarioContext, packageName: string, service: string, method: string) {
    const expected = (value: string): string | undefined => (value === '(none)' ? undefined : value);
    const parsed = this.require<GrpcMethodName>('grpc.method');
    assert.equal(parsed.package, expected(packageName));
    assert.equal(parsed.service, expected(service));
    assert.equal(parsed.method, expected(method));
  },
);

const root = protobuf.loadSync(TEST_PROTO);
const messageType = root.lookupType('archinest.test.v1.TestMessage');
const otherType = new protobuf.Type('Other').add(new protobuf.Field('data', 1, 'string'));

class TestMessageDto extends BaseProtobufDto {
  static override readonly protoType: ProtobufMessageType = messageType;

  @IsString()
  data!: string;

  @IsString()
  userId!: string;
}

class UnmappedDto extends BaseProtobufDto {
  @IsString()
  data!: string;
}

Given('a protobuf DTO mapped to the test message type', function (this: ScenarioContext) {
  this.store('grpc.dto', TestMessageDto);
});

Given('a protobuf DTO without a mapped message type', function (this: ScenarioContext) {
  this.store('grpc.dto', UnmappedDto);
});

async function build(world: ScenarioContext, message: object): Promise<void> {
  const dto = world.require<typeof TestMessageDto>('grpc.dto');
  const error = await captureError(() => world.store('grpc.built', dto.fromProto(message)));
  world.store('grpc.dtoError', error);
}

When('the DTO is built from a message with data {string}', async function (this: ScenarioContext, data: string) {
  await build(this, messageType.fromObject({ data }));
});

When('the DTO is built from a message of another type', async function (this: ScenarioContext) {
  await build(this, otherType.fromObject({ data: 'x' }));
});

Then('the DTO holds data {string}', function (this: ScenarioContext, data: string) {
  assert.equal(this.require<TestMessageDto>('grpc.built').data, data);
});

Then('the DTO turns back into a message of the mapped type with data {string}', function (this: ScenarioContext, data: string) {
  const message = this.require<TestMessageDto>('grpc.built').toProto<{ $type: unknown; data: string }>();
  assert.equal(message.$type, messageType);
  assert.equal(message.data, data);
});

Then('the protobuf DTO failed with error code {string}', function (this: ScenarioContext, code: string) {
  const error = this.require<unknown>('grpc.dtoError');
  assert.ok(error instanceof BaseError);
  assert.equal(error.code, code);
});

Given('a running gRPC test server with a method-recording server interceptor', async function (this: ScenarioContext) {
  await startGrpcServer(this, { interceptors: [recordingServer(this)] });
});

When('a {string} call is made to the test server', async function (this: ScenarioContext, kind: RpcKind) {
  this.store('grpc.outcome', await invoke(grpcServer(this).url, kind));
});

Then(
  'the server interceptor saw package {string}, service {string} and method {string}',
  function (this: ScenarioContext, packageName: string, service: string, method: string) {
    const parsed = this.require<GrpcMethodName>('grpc.method');
    assert.deepEqual([parsed.package, parsed.service, parsed.method], [packageName, service, method]);
  },
);

Given('a running gRPC test server with call metrics', async function (this: ScenarioContext) {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  const meterProvider = new MeterProvider({ readers: [reader] });
  this.onCleanup(() => meterProvider.shutdown());
  this.store('grpc.metrics', { exporter, reader });
  const config = new GrpcTestConfig();
  config.OTEL.IS_ENABLED = true;
  config.OTEL.METRICS_ENABLED = true;
  await startGrpcServer(this, { config, metrics: { meterProvider } });
});

interface Point {
  attributes: Record<string, unknown>;
  value: number | { count: number };
}

async function points(world: ScenarioContext, name: string): Promise<Point[]> {
  const { exporter, reader } = world.require<{ exporter: InMemoryMetricExporter; reader: PeriodicExportingMetricReader }>(
    'grpc.metrics',
  );
  await reader.forceFlush();
  const metrics = exporter.getMetrics().at(-1)?.scopeMetrics.flatMap((scope) => scope.metrics) ?? [];
  return (metrics.find((metric) => metric.descriptor.name === name)?.dataPoints ?? []) as unknown as Point[];
}

Then(
  'the gRPC duration metric has one {string} call to {string}',
  async function (this: ScenarioContext, code: string, method: string) {
    const [point, ...others] = await points(this, 'rpc.server.call.duration');
    assert.equal(others.length, 0);
    assert.equal(point?.attributes['rpc.method'], method);
    assert.equal(point.attributes['rpc.response.status_code'], code);
    assert.equal((point.value as { count: number }).count, 1);
  },
);

Then('the gRPC active request count is {int}', async function (this: ScenarioContext, count: number) {
  const [point] = await points(this, 'rpc.server.active_requests');
  assert.equal(point?.value, count);
});

class RewritingInterceptor extends GrpcClientInterceptor {
  constructor(private readonly data: string) {
    super();
  }

  intercept(details: ClientCallDetails): ClientCallDetails {
    return details;
  }

  override async interceptRequest(): Promise<unknown> {
    await Promise.resolve();
    return { data: this.data };
  }
}

Given('a client interceptor rewriting each request to {string}', function (this: ScenarioContext, data: string) {
  this.store('grpc.interceptor', new RewritingInterceptor(data));
});

Given(
  'a gRPC test server with language {string} whose unary method fails with {string}',
  async function (this: ScenarioContext, language: string, name: string) {
    assert.equal(name, 'NotFoundError');
    await startGrpcServer(this, {
      config: GrpcTestConfig.load({ env: { LANGUAGE: language } }),
      behaviour: {
        unary: () => {
          throw new NotFoundError();
        },
      },
    });
  },
);

When('the unary method is called without options', async function (this: ScenarioContext) {
  this.store('grpc.outcome', await invoke(grpcServer(this).url, 'unary_unary'));
});

Then('the call fails with the {string} message of NotFoundError', function (this: ScenarioContext, language: LanguageType) {
  assert.equal(outcomeOf(this).error?.details, localizeError(new NotFoundError(), language));
});

Given('a gRPC test server allowing {int} concurrent call', async function (this: ScenarioContext, maximum: number) {
  const waiting: (() => void)[] = [];
  this.store('grpc.waiting', waiting);
  await startGrpcServer(this, {
    config: GrpcTestConfig.load({ env: { GRPC__MAX_CONCURRENT_RPCS: String(maximum) } }),
    behaviour: {
      unary: async (request) => {
        await new Promise<void>((resolve) => waiting.push(resolve));
        return { data: request.data };
      },
    },
  });
});

When('two unary calls overlap', async function (this: ScenarioContext) {
  const waiting = this.require<(() => void)[]>('grpc.waiting');
  const held = invoke(grpcServer(this).url, 'unary_unary');
  await eventually(() => waiting[0]);
  const refused = await invoke(grpcServer(this).url, 'unary_unary');
  waiting.shift()?.();
  this.store('grpc.outcomes', [await held, refused]);
});

Then('one call is served and one is refused as {string}', function (this: ScenarioContext, code: string) {
  const [served, refused] = this.require<RpcOutcome[]>('grpc.outcomes');
  assert.equal(served?.error, undefined);
  assert.equal(status[refused?.error?.code ?? status.OK], code);
});

const stampedType = new protobuf.Root()
  .addJSON(protobuf.common.get('google/protobuf/timestamp.proto')?.nested ?? {})
  .define('archinest.test.v1')
  .add(new protobuf.Type('Stamped').add(new protobuf.Field('at', 1, 'google.protobuf.Timestamp')));

class StampedDto extends BaseProtobufDto {
  static override readonly protoType: ProtobufMessageType = stampedType.lookupType('Stamped');
  @IsString() at!: string;
}

Given('a protobuf DTO with a timestamp field', function (this: ScenarioContext) {
  this.store('grpc.stamped', StampedDto);
});

When('the DTO is built from a message stamped {int} seconds after the epoch', function (this: ScenarioContext, seconds: number) {
  const message = stampedType.lookupType('Stamped').fromObject({ at: { seconds } });
  this.store('grpc.built', this.require<typeof StampedDto>('grpc.stamped').fromProto(message));
});

Then('the DTO timestamp is {string}', function (this: ScenarioContext, text: string) {
  assert.equal(this.require<StampedDto>('grpc.built').at, text);
});

Then('the DTO turns back into a message stamped {int} seconds after the epoch', function (this: ScenarioContext, seconds: number) {
  const message = this.require<StampedDto>('grpc.built').toProto<{ at: { seconds: unknown } }>();
  assert.equal(Number(message.at.seconds), seconds);
});
