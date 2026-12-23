import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { OtlpReceiver, spanAttribute, spansOf } from '../../packages/observability/test/support/receiver.js';
import { runFixture } from '../test_helpers_otel.js';
import type { ScenarioContext } from '../scenario_context.js';

const RPC = 'archinest.test.v1.TestService/Unary';
const SERVER = 2;
const CLIENT = 3;

interface Exchange {
  received: string[];
  receiver: OtlpReceiver;
}

interface Point {
  attributes: { key: string; value: { stringValue?: string } }[];
  count?: string | number;
  asInt?: string | number;
  asDouble?: number;
  explicitBounds?: number[];
}

interface Metric {
  name: string;
  unit: string;
  histogram?: { dataPoints: Point[] };
  sum?: { dataPoints: Point[] };
}

async function run(world: ScenarioContext, propagator: string, headers: Record<string, string>): Promise<void> {
  const receiver = new OtlpReceiver();
  await receiver.start();
  world.onCleanup(() => receiver.stop());
  const { stdout } = await runFixture('grpcTrace', {
    OTEL__OTLP_ENDPOINT: receiver.origin,
    OTEL__PROPAGATORS: propagator,
    OTEL__INSTRUMENTATIONS: 'http,grpc,nestjs',
    INBOUND_HEADERS: JSON.stringify(headers),
  });
  const reply = JSON.parse(stdout.trim().split('\n').at(-1) as string) as { status: number; data: string; received: string[] };
  assert.deepEqual([reply.status, reply.data], [200, 'traced']);
  world.store('grpc.exchange', { received: reply.received, receiver });
}

function exchange(world: ScenarioContext): Exchange {
  return world.require<Exchange>('grpc.exchange');
}

function spans(world: ScenarioContext): ReturnType<typeof spansOf> {
  return spansOf(exchange(world).receiver.json('/v1/traces'));
}

function rpcSpan(world: ScenarioContext, kind: number): ReturnType<typeof spansOf>[number] {
  const found = spans(world).filter((span) => span.kind === kind && span.name === `grpc.${RPC}`);
  assert.equal(found.length, 1, JSON.stringify(spans(world).map((span) => [span.kind, span.name])));
  return found[0] as ReturnType<typeof spansOf>[number];
}

function metric(world: ScenarioContext, name: string): Metric {
  const payloads = exchange(world).receiver.json('/v1/metrics') as {
    resourceMetrics: { scopeMetrics: { metrics: Metric[] }[] }[];
  }[];
  const found = payloads
    .flatMap((payload) => payload.resourceMetrics.flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics)))
    .findLast((candidate) => candidate.name === name);
  assert.ok(found !== undefined, `metric ${name} was not exported`);
  return found;
}

When('an instrumented application calls its gRPC method with the propagators {string}', async function (this: ScenarioContext, propagator: string) {
  await run(this, propagator, {});
});

When('an instrumented application that calls gRPC is requested with the header {word} {string} and the propagators {string}', async function (this: ScenarioContext, header: string, value: string, propagator: string) {
  await run(this, propagator, { [header]: value });
});

Then('the gRPC server received the metadata key {string} and not {string}', function (this: ScenarioContext, header: string, other: string) {
  const { received } = exchange(this);
  assert.ok(received.includes(header) && !received.includes(other), received.join(', '));
});

Then('the gRPC server span is a child of the gRPC client span', function (this: ScenarioContext) {
  const client = rpcSpan(this, CLIENT);
  const server = rpcSpan(this, SERVER);
  assert.deepEqual([server.traceId, server.parentSpanId], [client.traceId, client.spanId]);
});

Then('every exported span belongs to trace {string}', function (this: ScenarioContext, traceId: string) {
  rpcSpan(this, SERVER);
  assert.deepEqual([...new Set(spans(this).map((span) => span.traceId))], [traceId]);
});

Then('the gRPC server has one server span for the call', function (this: ScenarioContext) {
  const server = rpcSpan(this, SERVER);
  assert.equal(spanAttribute(server, 'rpc.method'), 'Unary');
  const others = spans(this).filter((span) => span.kind === SERVER && span.name.includes('TestService'));
  assert.equal(others.length, 1);
});

Then('the exported {string} histogram counts the gRPC call', function (this: ScenarioContext, name: string) {
  const points = metric(this, name).histogram?.dataPoints ?? [];
  assert.deepEqual(points.map((point) => Number(point.count)), [1]);
});

Then('the exported {string} counter nets to 0', function (this: ScenarioContext, name: string) {
  const points = metric(this, name).sum?.dataPoints ?? [];
  assert.ok(points.length > 0);
  for (const point of points) assert.equal(Number(point.asInt ?? point.asDouble), 0);
});

Then('the {string} and {string} histograms have the same unit and buckets', function (this: ScenarioContext, first: string, second: string) {
  const [a, b] = [metric(this, first), metric(this, second)];
  assert.equal(a.unit, b.unit);
  assert.deepEqual(a.histogram?.dataPoints[0]?.explicitBounds, b.histogram?.dataPoints[0]?.explicitBounds);
});
