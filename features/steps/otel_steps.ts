import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { context, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import type { OtelConfigSection } from '@archinest/core';
import { recordSpanError } from '@archinest/observability';
import { startCollectorTelemetry } from '../otel_collector.js';
import { TracedService, decorate } from '../otel_fixtures.js';
import type { Behaviour, DecoratorKind, Flavour } from '../otel_fixtures.js';
import { functionUnderTest, reconfigure, startAmbient } from '../otel_session.js';
import type { Ambient } from '../otel_session.js';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

function register(
  world: ScenarioContext,
  kind: DecoratorKind,
  flavour: Flavour,
  behaviour: Behaviour,
  options: Record<string, unknown>,
  parameter: 'userId' | 'password' | 'payload' = 'userId',
): void {
  const name = options['name'] as string | undefined;
  world.store('function-under-test', {
    call: decorate(kind, options, flavour, behaviour, parameter),
    spanName: name ?? 'Holder.work',
    metricName: name ?? '',
    kind,
  });
}

async function invoke(world: ScenarioContext, args: Record<string, unknown> = {}): Promise<void> {
  const target = functionUnderTest(world);
  const ambient = world.get<Ambient>('ambient');
  const run = (): unknown => target.call(args);
  const outcome = await captureError(async () => {
    const result = ambient === undefined || target.kind !== 'traced-root' ? run() : context.with(ambient.context, run);
    world.store('result', await result);
  });
  world.store('error', outcome);
}

Given('OpenTelemetry is configured with the collector', function (this: ScenarioContext) {
  startCollectorTelemetry(this);
});

Given('OpenTelemetry is configured with the collector over {string}', async function (this: ScenarioContext, protocol: string) {
  await reconfigure(this, { PROTOCOL: protocol } as Partial<OtelConfigSection>);
});

Given('a/an {word} function decorated with Traced named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'traced', flavour, 'returns', { name });
});

Given('a sync function decorated with Traced that captures arg {string}', function (this: ScenarioContext, argument: string) {
  register(this, 'traced', 'sync', 'returns', { captureArgs: [argument] }, argument as 'userId' | 'password');
});

Given('a sync function decorated with Traced that captures a payload with a circular reference', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'returns', { captureArgs: ['payload'] }, 'payload');
});

Given('a sync function decorated with Traced that raises an error', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'throws-runtime', {});
});

Given('a sync function decorated with Traced that raises NotFoundError', function (this: ScenarioContext) {
  register(this, 'traced', 'sync', 'throws-not-found', {});
});

Given('a sync function decorated with Traced and static attribute password {string}', function (this: ScenarioContext, password: string) {
  register(this, 'traced', 'sync', 'returns', { attributes: { password } });
});

Given('a sync function decorated with TracedRoot named {string}', function (this: ScenarioContext, name: string) {
  register(this, 'traced-root', 'sync', 'returns', { name });
});

Given('a/an {word} function decorated with MeasureDuration named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'measure-duration', flavour, 'returns', { name });
});

Given('a sync function decorated with MeasureDuration named {string} that raises NotFoundError', function (this: ScenarioContext, name: string) {
  register(this, 'measure-duration', 'sync', 'throws-not-found', { name });
});

Given('a sync function decorated with MeasureDuration named {string} that raises an error', function (this: ScenarioContext, name: string) {
  register(this, 'measure-duration', 'sync', 'throws-runtime', { name });
});

Given('a/an {word} function decorated with CountCalls named {string}', function (this: ScenarioContext, flavour: Flavour, name: string) {
  register(this, 'count-calls', flavour, 'returns', { name });
});

Given('an ambient parent span is active', function (this: ScenarioContext) {
  startAmbient(this);
});

Given('a class decorated with TracedClass', function (this: ScenarioContext) {
  this.store('traced-service', new TracedService());
});

When('I apply {word} to an async function and call it', async function (this: ScenarioContext, decorator: string) {
  const kinds: Record<string, DecoratorKind> = {
    MeasureDuration: 'measure-duration',
    CountCalls: 'count-calls',
    Traced: 'traced',
    TracedRoot: 'traced-root',
  };
  const kind = kinds[decorator] as DecoratorKind;
  register(this, kind, 'async', 'returns', { name: `bdd.outline.${decorator}`.toLowerCase() });
  await invoke(this, { userId: 1 });
});

When('I call the traced/measured/counted sync/async function', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the traced/measured/counted sync/async function and it fails', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the traced sync function with userId {int}', async function (this: ScenarioContext, userId: number) {
  await invoke(this, { userId });
});

When('I call the traced sync function with password {string}', async function (this: ScenarioContext, password: string) {
  await invoke(this, { password });
});

When('I call the traced sync function with a circular payload', async function (this: ScenarioContext) {
  const payload: Record<string, unknown> = { name: 'loop' };
  payload['self'] = payload;
  await invoke(this, { payload });
});

When('I call the traced sync function with an unserializable payload', async function (this: ScenarioContext) {
  const payload = {
    toJSON(): never {
      throw new Error('cannot serialize');
    },
  };
  await invoke(this, { payload });
});

When('I call the traced root function under the ambient parent', async function (this: ScenarioContext) {
  await invoke(this, { userId: 1 });
});

When('I call the public method and the private method on the traced class', function (this: ScenarioContext) {
  const service = this.require<TracedService>('traced-service');
  service.publicMethod();
  service._privateMethod();
});

Given('an active recording span named {string}', function (this: ScenarioContext, name: string) {
  this.store('manual-span', trace.getTracer('bdd').startSpan(name));
  this.store('function-under-test', { call: () => undefined, spanName: name, metricName: '', kind: 'manual' });
});

When('I capture an exception on the current span', function (this: ScenarioContext) {
  const span = this.require<Span>('manual-span');
  recordSpanError(span, new Error('manual failure'));
  span.end();
});

Then('the decorated function should return its result', function (this: ScenarioContext) {
  assert.equal(this.require<unknown>('result'), 'ok');
});
