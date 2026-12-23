import assert from 'node:assert/strict';
import { flushObservability } from '@archinest/observability';
import type { ScenarioContext } from './scenario_context.js';
import { ContainerManager } from './test_containers.js';
import { eventually, uniqueName } from './test_helpers.js';
import { runFixture } from './test_helpers_otel.js';

export interface ApmTarget {
  service: string;
  endpoint: string;
}

export interface ApmEvent {
  processor?: { event?: string };
  span?: { name?: string; type?: string; subtype?: string };
  transaction?: { name?: string; type?: string };
}

export interface ApmLog {
  message?: string;
  trace?: { id?: string };
}

export function apmTarget(world: ScenarioContext, route: string): ApmTarget {
  const endpoint =
    route === 'directly'
      ? ContainerManager.get('apm-server').endpoint
      : ContainerManager.get('otel-collector-apm').grpcEndpoint;
  const target = { service: uniqueName('archinest-apm'), endpoint };
  world.store('apm-target', target);
  return target;
}

export async function runAdapterSpans(world: ScenarioContext, operation: string, settings: object): Promise<void> {
  const target = world.get<ApmTarget>('apm-target');
  const environment: Record<string, string> = { ADAPTER_REQUEST: JSON.stringify({ operation, settings }) };
  if (target !== undefined) {
    environment['OTEL__PROTOCOL'] = 'grpc';
    environment['OTEL__OTLP_ENDPOINT'] = target.endpoint;
    environment['OTEL_SEMCONV_STABILITY_OPT_IN'] = 'http';
  }
  const run = await runFixture('adapterSpans', environment, target === undefined ? {} : { service: target.service });
  assert.equal(run.stdout.trim().split('\n').at(-1), 'done');
  world.store('adapter-span-run', run);
}

async function search<T>(index: string, service: string): Promise<T[]> {
  const base = `${ContainerManager.get('apm-server').elasticsearchUrl}/${index}`;
  await fetch(`${base}/_refresh`, { method: 'POST' });
  const response = await fetch(`${base}/_search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ size: 200, query: { term: { 'service.name': service } } }),
  });
  if (response.status === 404 || response.status === 503) return [];
  assert.ok(response.ok, `Elasticsearch answered ${response.status}`);
  const body = (await response.json()) as { hits: { hits: { _source: T }[] } };
  return body.hits.hits.map((hit) => hit._source);
}

async function stored<T>(index: string, service: string, matches: (document: T) => boolean, description: string): Promise<T> {
  let seen: T[] = [];
  return eventually(
    async () => {
      await flushObservability();
      seen = await search<T>(index, service);
      return seen.find(matches);
    },
    { timeoutMs: 30_000, intervalMs: 500, description },
  ).catch(() => assert.fail(`${description} was not stored; stored: ${JSON.stringify(seen)}`));
}

function serviceOf(world: ScenarioContext): string {
  return world.require<ApmTarget>('apm-target').service;
}

export function storedEvent(world: ScenarioContext, matches: (event: ApmEvent) => boolean, description: string): Promise<ApmEvent> {
  return stored('traces-apm*', serviceOf(world), matches, description);
}

export async function storedMetric(world: ScenarioContext, name: string): Promise<void> {
  await stored<Record<string, unknown>>('metrics-apm.app.*', serviceOf(world), (document) => name in document, `metric ${name}`);
}

export function storedLog(world: ScenarioContext, message: string): Promise<ApmLog> {
  return stored<ApmLog>('logs-apm.app.*', serviceOf(world), (log) => log.message === message, `log ${message}`);
}

export async function storedEvents(
  world: ScenarioContext,
  count: number,
  matches: (event: ApmEvent) => boolean,
  description: string,
): Promise<void> {
  let found: ApmEvent[] = [];
  await eventually(
    async () => {
      await flushObservability();
      found = (await search<ApmEvent>('traces-apm*', serviceOf(world))).filter(matches);
      return found.length >= count || undefined;
    },
    { timeoutMs: 30_000, intervalMs: 500, description },
  ).catch(() => assert.fail(`${description} were not stored; matched ${found.length}`));
}

export async function storedServiceMetric(
  service: string,
  matches: (document: Record<string, unknown>) => boolean,
  description: string,
): Promise<void> {
  await stored<Record<string, unknown>>('metrics-apm*', service, matches, description);
}
