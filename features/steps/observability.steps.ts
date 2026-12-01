import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { context, trace } from '@opentelemetry/api';
import { LogLevel } from '@archinest/core';
import { RequestContext, StructuredLogger, createStructuredLogger } from '@archinest/observability';
import type { StructuredLoggerOptions } from '@archinest/observability';
import { createCapture, memory, pathValue, startMemory } from '../support/otel-memory.js';
import type { Capture } from '../support/otel-memory.js';
import { createRequestContext } from '../support/otel-nest-app.js';
import type { ScenarioContext } from '../support/world.js';

type Method = 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';

const LEVEL_NAMES: Record<string, LogLevel> = {
  trace: LogLevel.Trace,
  debug: LogLevel.Debug,
  info: LogLevel.Info,
  warn: LogLevel.Warn,
  error: LogLevel.Error,
  fatal: LogLevel.Fatal,
};

function logger(world: ScenarioContext): StructuredLogger {
  return world.require<StructuredLogger>('structured-logger');
}

function capture(world: ScenarioContext): Capture {
  return world.require<Capture>('log-capture');
}

function build(world: ScenarioContext, options: StructuredLoggerOptions): void {
  const output = createCapture();
  world.store('log-capture', output);
  world.store('structured-logger', createStructuredLogger({ destination: output.stream, ...options }));
}

function lastLine(world: ScenarioContext): Record<string, unknown> {
  const lines = capture(world).lines();
  const line = lines[lines.length - 1];
  assert.ok(line, 'no log line was written');
  return line;
}

Given('a structured logger writing JSON', function (this: ScenarioContext) {
  build(this, {});
});

Given('a structured logger with level {word}', function (this: ScenarioContext, level: string) {
  build(this, { level: LEVEL_NAMES[level] as LogLevel });
});

Given('a structured logger with base fields service {string} and version {string}', function (this: ScenarioContext, service: string, version: string) {
  build(this, { base: { service, version } });
});

Given('a structured logger redacting fields {string} with censor {string}', function (this: ScenarioContext, fields: string, censor: string) {
  build(this, { redact: { fields: fields.split(','), censor } });
});

Given('a structured logger exporting to OpenTelemetry from level {word}', function (this: ScenarioContext, level: string) {
  startMemory(this);
  build(this, { level: LogLevel.Debug, otel: { enabled: true, level: LEVEL_NAMES[level] as LogLevel } });
});

Given('a structured logger that also exports to OpenTelemetry', function (this: ScenarioContext) {
  startMemory(this);
  build(this, { otel: { enabled: true } });
});

Given('OpenTelemetry records in memory', function (this: ScenarioContext) {
  startMemory(this);
});

Given('a request context service', async function (this: ScenarioContext) {
  this.store('request-context', await createRequestContext(this));
});

When('I log {string} with the {word} method', function (this: ScenarioContext, message: string, method: Method) {
  logger(this)[method](message);
});

When('I log {string} with context {string}', function (this: ScenarioContext, message: string, context: string) {
  logger(this).log(message, context);
});

When('I log {string} followed by the number {int}', function (this: ScenarioContext, message: string, extra: number) {
  logger(this).log(message, extra);
});

When('I log the object message {string} with attribute {string} set to {int}', function (this: ScenarioContext, message: string, key: string, value: number) {
  logger(this).log({ message, [key]: value });
});

When('I log {string} with attribute {string} set to {string}', function (this: ScenarioContext, message: string, key: string, value: string) {
  logger(this).log(message, { [key]: value });
});

When('I log {string} with a nested header {string} set to {string}', function (this: ScenarioContext, message: string, header: string, value: string) {
  logger(this).log(message, { request: { headers: { [header]: value, accept: 'json' } } });
});

When('I log an error {string} carrying a TypeError {string}', function (this: ScenarioContext, message: string, reason: string) {
  logger(this).error(message, new TypeError(reason));
});

When('I log the failure {string} with the stack text {string} and context {string}', function (this: ScenarioContext, message: string, stack: string, context: string) {
  logger(this).error(message, stack, context);
});

When('I replace the enabled log levels with {string}', function (this: ScenarioContext, levels: string) {
  logger(this).setLogLevels(levels.split(',') as Method[]);
});

When('I create a child logger with binding {string} set to {string}', function (this: ScenarioContext, key: string, value: string) {
  this.store('structured-logger', logger(this).child({ [key]: value }));
});

When('I log {string} inside a request context with id {string} and actor {string}', function (this: ScenarioContext, message: string, requestId: string, actor: string) {
  const requests = this.require<RequestContext>('request-context');
  requests.run(() => {
    requests.setAttribute('tenant', 'acme');
    logger(this).log(message);
  }, { requestId, actor: { id: actor, type: 'user' } });
});

When('I log {string} while the span {string} is active', function (this: ScenarioContext, message: string, name: string) {
  const span = trace.getTracer('bdd').startSpan(name);
  this.store('active-span', span);
  context.with(trace.setSpan(context.active(), span), () => logger(this).log(message));
  span.end();
});

Then('the last log line should have field {string} equal to {string}', function (this: ScenarioContext, path: string, expected: string) {
  assert.equal(String(pathValue(lastLine(this), path)), expected);
});

Then('the last log line should have field {string} equal to the number {int}', function (this: ScenarioContext, path: string, expected: number) {
  assert.equal(pathValue(lastLine(this), path), expected);
});

Then('the last log line should not have field {string}', function (this: ScenarioContext, path: string) {
  assert.equal(pathValue(lastLine(this), path), undefined);
});

Then('the last log line should have a field {string} that matches {string}', function (this: ScenarioContext, path: string, pattern: string) {
  assert.match(String(pathValue(lastLine(this), path)), new RegExp(pattern));
});

Then('the number of written log lines should be {int}', function (this: ScenarioContext, count: number) {
  assert.equal(capture(this).lines().length, count);
});

Then('the log level {word} should be enabled', function (this: ScenarioContext, level: Method) {
  assert.equal(logger(this).isLevelEnabled(level), true);
});

Then('the log level {word} should be disabled', function (this: ScenarioContext, level: Method) {
  assert.equal(logger(this).isLevelEnabled(level), false);
});

Then('the last log line should carry the trace and span ids of the active span', function (this: ScenarioContext) {
  const ids = this.require<{ spanContext(): { traceId: string; spanId: string } }>('active-span').spanContext();
  const line = lastLine(this);
  assert.equal(line['trace_id'], ids.traceId);
  assert.equal(line['span_id'], ids.spanId);
  assert.equal(line['trace_flags'], '01');
});

Then('the OpenTelemetry log records should be {string}', function (this: ScenarioContext, bodies: string) {
  const expected = bodies === '' ? [] : bodies.split(',');
  assert.deepEqual(memory(this).logRecords.map((record) => record.body), expected);
});

Then('the OpenTelemetry log record {string} should have severity {string}', function (this: ScenarioContext, message: string, severity: string) {
  assert.equal(memory(this).logRecords.find((record) => record.body === message)?.severityText, severity);
});

Then('the OpenTelemetry log record {string} should have attribute {string} equal to {string}', function (this: ScenarioContext, message: string, key: string, expected: string) {
  assert.equal(memory(this).logRecords.find((record) => record.body === message)?.attributes[key], expected);
});

Then('the OpenTelemetry log record {string} should have an exception stack trace', function (this: ScenarioContext, message: string) {
  const stack = memory(this).logRecords.find((record) => record.body === message)?.attributes['exception.stacktrace'];
  assert.ok(typeof stack === 'string' && stack.includes('TypeError'));
});
