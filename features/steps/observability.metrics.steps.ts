import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Metrics } from '@archinest/observability';
import { decorate } from '../support/otel-fixtures.js';
import type { Behaviour, DecoratorKind } from '../support/otel-fixtures.js';
import { memory, startMemory } from '../support/otel-memory.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

interface Point {
  attributes: Record<string, unknown>;
  value: unknown;
}

function metrics(world: ScenarioContext): Metrics {
  return world.require<Metrics>('metrics-service');
}

async function points(world: ScenarioContext, name: string): Promise<Point[]> {
  const metric = await memory(world).metric(name);
  assert.ok(metric, `no metric named ${name}`);
  return metric.dataPoints as unknown as Point[];
}

function numeric(value: unknown): number {
  return typeof value === 'number' ? value : Number((value as { sum?: number }).sum);
}

Given('in-memory metrics with the duration buckets {string}', function (this: ScenarioContext, buckets: string) {
  const telemetry = startMemory(this, { METRICS_DURATION_BUCKETS_S: buckets === '' ? [] : buckets.split(',') });
  this.store('metrics-service', new Metrics({ config: telemetry.config }));
});

Given('an in-memory function decorated with {word} named {string} that {word}', function (this: ScenarioContext, decorator: string, name: string, behaviour: string) {
  startMemory(this);
  const kind: DecoratorKind = decorator === 'CountCalls' ? 'count-calls' : 'measure-duration';
  const mapped: Behaviour = behaviour === 'returns' ? 'returns' : behaviour === 'fails' ? 'throws-runtime' : 'throws-not-found';
  this.store('function-under-test', { call: decorate(kind, { name }, 'sync', mapped), spanName: '', metricName: name, kind });
});

When('I add {int} to the counter {string} with attribute {string} set to {string}', function (this: ScenarioContext, amount: number, name: string, key: string, value: string) {
  metrics(this).counter(name).add(amount, { [key]: value });
});

When('I increment the up-down counter {string} twice and decrement it once', function (this: ScenarioContext, name: string) {
  const counter = metrics(this).upDownCounter(name);
  counter.increment();
  counter.increment({ side: 'a' });
  counter.decrement();
});

When('I set the gauge {string} to {int} and then to {int}', function (this: ScenarioContext, name: string, first: number, second: number) {
  const gauge = metrics(this).gauge(name);
  gauge.set(first);
  gauge.set(second);
});

When('I record {float} in the histogram {string} with unit {string}', function (this: ScenarioContext, value: number, name: string, unit: string) {
  metrics(this).histogram(name, { unit }).record(value);
});

When('I record {float} in the histogram {string} with buckets {string}', function (this: ScenarioContext, value: number, name: string, buckets: string) {
  metrics(this).histogram(name, { unit: 's', buckets: buckets.split(',').map(Number) }).record(value);
});

When('I time the histogram {string} with a stop that adds the attribute {string}', function (this: ScenarioContext, name: string, key: string) {
  const stop = metrics(this).histogram(name, { unit: 's' }).startTimer({ stage: 'run' });
  this.store('timer-seconds', stop({ [key]: 'done' }));
});

When('I measure a successful and a failing job with the histogram {string}', async function (this: ScenarioContext, name: string) {
  const histogram = metrics(this).histogram(name, { unit: 's' });
  await histogram.measure(() => 'fine');
  this.store('error', await captureError(() => histogram.measure(() => Promise.reject(new TypeError('job failed')))));
});

When('I observe the gauge {string} as the number {int}', function (this: ScenarioContext, name: string, value: number) {
  metrics(this).observableGauge(name, () => value);
});

When('I observe the gauge {string} for the queues {string} and {string}', function (this: ScenarioContext, name: string, first: string, second: string) {
  metrics(this).observableGauge(name, () => [
    { value: 1, attributes: { queue: first } },
    { value: 2, attributes: { queue: second } },
  ]);
});

When('I create the counter {string} twice', function (this: ScenarioContext, name: string) {
  this.store('same-instrument', metrics(this).counter(name) === metrics(this).counter(name));
});

When('I call the in-memory instrumented function {int} time(s)', async function (this: ScenarioContext, times: number) {
  const target = this.require<{ call: (arguments_?: Record<string, unknown>) => unknown }>('function-under-test');
  for (let index = 0; index < times; index += 1) await captureError(() => target.call({ userId: 1 }));
});

When('I restart in-memory telemetry', async function (this: ScenarioContext) {
  await memory(this).stop();
  memory(this).start();
});

Then('the metric {string} should have the single value {int}', async function (this: ScenarioContext, name: string, expected: number) {
  const found = await points(this, name);
  assert.equal(found.length, 1);
  assert.equal(numeric(found[0]?.value), expected);
});

Then('the metric {string} should have the value {int} for attribute {string} equal to {string}', async function (this: ScenarioContext, name: string, expected: number, key: string, value: string) {
  const found = await points(this, name);
  assert.equal(numeric(found.find((point) => point.attributes[key] === value)?.value), expected);
});

Then('the metric {string} should sum to {int}', async function (this: ScenarioContext, name: string, expected: number) {
  const found = await points(this, name);
  assert.equal(found.reduce((total, point) => total + numeric(point.value), 0), expected);
});

Then('the histogram {string} should use the bucket boundaries {string}', async function (this: ScenarioContext, name: string, boundaries: string) {
  const [point] = await points(this, name);
  const value = point?.value as { buckets: { boundaries: number[] } } | undefined;
  assert.deepEqual(value?.buckets.boundaries, boundaries.split(',').map(Number));
});

Then('the histogram {string} should use the SDK default bucket boundaries', async function (this: ScenarioContext, name: string) {
  const [point] = await points(this, name);
  const value = point?.value as { buckets: { boundaries: number[] } } | undefined;
  assert.ok(value?.buckets.boundaries.includes(250));
});

Then('the histogram {string} should hold {int} datapoint(s) with count {int}', async function (this: ScenarioContext, name: string, series: number, count: number) {
  const found = await points(this, name);
  assert.equal(found.length, series);
  assert.equal(found.reduce((total, point) => total + (point.value as { count: number }).count, 0), count);
});

Then('the histogram {string} should have a datapoint with {string} equal to {string}', async function (this: ScenarioContext, name: string, key: string, value: string) {
  const found = await points(this, name);
  assert.ok(found.some((point) => point.attributes[key] === value));
});

Then('the timer should have returned a non-negative number of seconds', function (this: ScenarioContext) {
  assert.ok(this.require<number>('timer-seconds') >= 0);
});

Then('both counter lookups should return the same instrument', function (this: ScenarioContext) {
  assert.equal(this.require<boolean>('same-instrument'), true);
});

Then('the metric {string} should have a datapoint with {string} equal to {string}', async function (this: ScenarioContext, name: string, key: string, value: string) {
  assert.ok((await points(this, name)).some((point) => point.attributes[key] === value));
});

Then('the metric {string} should have no datapoint with the attribute {string}', async function (this: ScenarioContext, name: string, key: string) {
  assert.ok((await points(this, name)).every((point) => point.attributes[key] === undefined));
});
