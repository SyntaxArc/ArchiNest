import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { context, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { InternalError, NotFoundError } from '@archinest/core';
import { errorType, isHandledClientError, recordSpanError } from '@archinest/observability';
import { decorate } from '../support/otel-fixtures.js';
import type { Behaviour, DecoratorKind, Flavour } from '../support/otel-fixtures.js';
import { memory, startMemory } from '../support/otel-memory.js';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

const FAILURES: Record<string, () => unknown> = {
  NotFoundError: () => new NotFoundError(),
  InternalError: () => new InternalError(),
  Error: () => new Error('plain'),
  'HttpException 404': () => new HttpException('missing', 404),
  'HttpException 502': () => new HttpException('upstream', 502),
  string: () => 'just text',
};

function define(
  world: ScenarioContext,
  kind: DecoratorKind,
  flavour: Flavour,
  behaviour: Behaviour,
  options: Record<string, unknown>,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): void {
  world.store('function-under-test', {
    call: decorate(kind, options, flavour, behaviour, parameter),
    spanName: (options['name'] as string | undefined) ?? 'Holder.work',
    metricName: (options['name'] as string | undefined) ?? '',
    kind,
  });
}

function target(world: ScenarioContext): { call: (arguments_?: Record<string, unknown>) => unknown } {
  return world.require('function-under-test');
}

function spanOf(world: ScenarioContext, name: string) {
  const span = memory(world).spanNamed(name);
  assert.ok(span, `no span named ${name}`);
  return span;
}

Given('Traced in-memory function {string} capturing {string} at index {int}', function (this: ScenarioContext, name: string, parameter: string, index: number) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, captureArgs: [index] }, parameter as 'userId');
});

Given('Traced in-memory function {string} capturing the payload', function (this: ScenarioContext, name: string) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, captureArgs: ['payload'] }, 'payload');
});

Given('Traced in-memory function {string} with kind CLIENT and static attribute {string} set to {string}', function (this: ScenarioContext, name: string, key: string, value: string) {
  startMemory(this);
  define(this, 'traced', 'sync', 'returns', { name, kind: 2, attributes: { [key]: value } });
});

Given('an async function decorated with Traced that raises an error', function (this: ScenarioContext) {
  startMemory(this);
  define(this, 'traced', 'async', 'throws-runtime', {});
});

Given('an in-memory sync function decorated with TracedRoot named {string}', function (this: ScenarioContext, name: string) {
  startMemory(this);
  define(this, 'traced-root', 'sync', 'returns', { name });
});

When('I call the in-memory function with the payload {string}', async function (this: ScenarioContext, payload: string) {
  this.store('error', await captureError(() => target(this).call({ payload })));
});

When('I call the in-memory function with a payload of {int} characters', async function (this: ScenarioContext, length: number) {
  this.store('error', await captureError(() => target(this).call({ payload: 'x'.repeat(length) })));
});

When('I call the in-memory function with an object payload holding {int} characters', async function (this: ScenarioContext, length: number) {
  this.store('error', await captureError(() => target(this).call({ payload: { text: 'x'.repeat(length) } })));
});

When('I call the in-memory function with the object payload {string}', async function (this: ScenarioContext, key: string) {
  this.store('error', await captureError(() => target(this).call({ payload: { [key]: 1 } })));
});

When('I call the in-memory function with userId {int}', async function (this: ScenarioContext, userId: number) {
  this.store('error', await captureError(() => target(this).call({ userId })));
});

When('I call the in-memory function with an undefined payload', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => target(this).call({})));
});

When('I call the in-memory function inside the ambient span {string}', async function (this: ScenarioContext, name: string) {
  const span = trace.getTracer('bdd').startSpan(name);
  this.store('ambient-span', span);
  this.store('error', await captureError(() => context.with(trace.setSpan(context.active(), span), () => target(this).call({ userId: 1 }))));
  span.end();
});

When('I record the failure {string} on a span', function (this: ScenarioContext, kind: string) {
  startMemory(this);
  const failure = (FAILURES[kind] as () => unknown)();
  const span = trace.getTracer('bdd').startSpan('failure_span');
  recordSpanError(span, failure);
  span.end();
  this.store('classified', { type: errorType(failure), handled: isHandledClientError(failure) });
});

Then('the in-memory span {string} should have attribute {string} equal to {string}', function (this: ScenarioContext, name: string, key: string, expected: string) {
  assert.equal(String(spanOf(this, name).attributes[key]), expected);
});

Then('the in-memory span {string} should have attribute {string} ending with {string}', function (this: ScenarioContext, name: string, key: string, suffix: string) {
  const value = spanOf(this, name).attributes[key];
  assert.ok(typeof value === 'string' && value.endsWith(suffix));
});

Then('the in-memory span {string} attribute {string} should be {int} characters long', function (this: ScenarioContext, name: string, key: string, length: number) {
  assert.equal(String(spanOf(this, name).attributes[key]).length, length);
});

Then('the in-memory span {string} should have kind {int}', function (this: ScenarioContext, name: string, kind: number) {
  assert.equal(spanOf(this, name).kind, kind);
});

Then('the in-memory span {string} should link to the ambient span and start a new trace', function (this: ScenarioContext, name: string) {
  const ambient = this.require<Span>('ambient-span').spanContext();
  const span = spanOf(this, name);
  assert.notEqual(span.spanContext().traceId, ambient.traceId);
  assert.equal(span.links[0]?.context.spanId, ambient.spanId);
});

Then('the in-memory span {string} should have status {word}', function (this: ScenarioContext, name: string, status: string) {
  const code = spanOf(this, name).status.code;
  assert.equal(code === 2 ? 'ERROR' : code === 1 ? 'OK' : 'UNSET', status);
});

Then('the in-memory span {string} should have {int} exception event(s)', function (this: ScenarioContext, name: string, count: number) {
  assert.equal(spanOf(this, name).events.filter((event) => event.name === 'exception').length, count);
});

Then('the in-memory span {string} should have error type {string}', function (this: ScenarioContext, name: string, type: string) {
  assert.equal(spanOf(this, name).attributes['error.type'], type);
});

Then('the failure should be classified as error type {string} and handled {word}', function (this: ScenarioContext, type: string, handled: string) {
  const classified = this.require<{ type: string; handled: boolean }>('classified');
  assert.equal(classified.type, type);
  assert.equal(classified.handled, handled === 'true');
});

Then('the failure span should have status {word}', function (this: ScenarioContext, status: string) {
  const code = spanOf(this, 'failure_span').status.code;
  assert.equal(code === 2 ? 'ERROR' : 'UNSET', status);
});
