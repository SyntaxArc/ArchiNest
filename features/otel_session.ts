import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { context, trace } from '@opentelemetry/api';
import type { Context, Span } from '@opentelemetry/api';
import type { OtelConfigSection } from '@archinest/core';
import { Metrics, shutdownObservability } from '@archinest/observability';
import { metricsOf, session, startCollectorTelemetry, waitForSignal } from './otel_collector.js';
import type { CollectorSession } from './otel_collector.js';
import type { Work } from './otel_fixtures.js';
import type { ScenarioContext } from './scenario_context.js';

export const SENTINEL = 'bdd.sentinel';

export interface FunctionUnderTest {
  call: Work;
  spanName: string;
  metricName: string;
  kind: string;
}

export interface Ambient {
  span: Span;
  context: Context;
}

export function functionUnderTest(world: ScenarioContext): FunctionUnderTest {
  return world.require<FunctionUnderTest>('function-under-test');
}

export function startAmbient(world: ScenarioContext): Ambient {
  const span = trace.getTracer('bdd-ambient').startSpan('ambient-parent');
  const ambient = { span, context: trace.setSpan(context.active(), span) };
  world.store('ambient', ambient);
  world.onCleanup(() => span.end());
  return ambient;
}

export async function reconfigure(world: ScenarioContext, overrides: Partial<OtelConfigSection>): Promise<CollectorSession> {
  await shutdownObservability();
  world.store('otel-settled', false);
  return startCollectorTelemetry(world, overrides);
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function exportAndSettle(world: ScenarioContext): Promise<void> {
  if (world.get('otel-settled') === true) return;
  const { config, service } = session(world);
  if (!config.IS_ENABLED) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    world.store('otel-settled', true);
    return;
  }
  const sentinel = config.METRICS_ENABLED;
  if (sentinel) new Metrics({ config }).counter(SENTINEL).add(1);
  await shutdownObservability();
  if (sentinel) {
    await waitForSignal('metrics', () => metricsOf(service), (items) => items.some((item) => item.name === SENTINEL));
  }
  world.store('otel-settled', true);
}
