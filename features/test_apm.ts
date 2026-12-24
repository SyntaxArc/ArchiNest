import assert from 'node:assert/strict';
import { flushObservability } from '@archinest/observability';
import type { ScenarioContext } from './scenario_context.js';
import { ContainerManager } from './test_containers.js';
import { eventually, uniqueName } from './test_helpers.js';
import { runFixture } from './test_helpers_otel.js';
import type { ChildRun } from './test_helpers_otel.js';

export interface ApmTarget {
  service: string;
  endpoint: string;
}

export interface ApmEvent {
  processor?: { event?: string };
  span?: { name?: string; type?: string; subtype?: string; db?: { type?: string } };
  transaction?: { name?: string; type?: string };
  labels?: { db_system?: string; db_system_name?: string };
  http?: { request?: { method?: string } };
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

export function settingsOf(section: object): Record<string, unknown> {
  const fields = Object.getOwnPropertyNames(section).map((name) => [name, (section as Record<string, unknown>)[name]] as const);
  return Object.fromEntries(
    fields.map(([name, value]) => [name, typeof value === 'object' && value !== null && !Array.isArray(value) ? settingsOf(value) : value]),
  );
}

export async function runAdapterSpans(world: ScenarioContext, operation: string, settings: object): Promise<void> {
  const target = world.get<ApmTarget>('apm-target');
  const environment: Record<string, string> = { ADAPTER_REQUEST: JSON.stringify({ operation, settings: settingsOf(settings) }) };
  if (target !== undefined) {
    environment['OTEL__PROTOCOL'] = 'grpc';
    environment['OTEL__OTLP_ENDPOINT'] = target.endpoint;
    environment['OTEL_SEMCONV_STABILITY_OPT_IN'] = 'http';
    environment['OTEL_LOG_LEVEL'] = 'error';
  }
  const options = target === undefined ? {} : { service: target.service };
  const run = await runFixture('adapterSpans', environment, options).catch((error: unknown) => {
    const { code, stderr = '' } = error as { code?: unknown; stderr?: string };
    const lines = stderr.split('\n').filter((line) => line.trim() !== '');
    const reported = lines.filter((line) => /error|code:|cause/i.test(line));
    const shown = (reported.length > 0 ? reported : lines.slice(-10)).slice(0, 12).join(' | ');
    assert.fail(`the ${operation} fixture exited with ${String(code)}: ${shown}`);
  });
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

function summary(event: ApmEvent): string {
  const { span, transaction, labels, http } = event;
  const database = span?.db?.type ?? labels?.db_system ?? labels?.db_system_name ?? '-';
  return `${event.processor?.event ?? '-'} ${span?.type ?? transaction?.type ?? '-'}/${span?.subtype ?? '-'} "${span?.name ?? transaction?.name ?? '-'}" db=${database} http=${http?.request?.method ?? '-'}`;
}

async function stored<T>(
  index: string,
  service: string,
  matches: (document: T) => boolean,
  description: string,
  line: (document: T) => string = (document) => JSON.stringify(document),
  reported = '',
): Promise<T> {
  let seen: T[] = [];
  return eventually(
    async () => {
      await flushObservability();
      seen = await search<T>(index, service);
      return seen.find(matches);
    },
    { timeoutMs: 30_000, intervalMs: 500, description },
  ).catch(() => assert.fail(`${description} was not stored; stored ${seen.length}:\n${seen.map(line).join('\n')}${reported}`));
}

function serviceOf(world: ScenarioContext): string {
  return world.require<ApmTarget>('apm-target').service;
}

export function storedEvent(world: ScenarioContext, matches: (event: ApmEvent) => boolean, description: string): Promise<ApmEvent> {
  const stderr = world.get<ChildRun>('adapter-span-run')?.stderr.trim() ?? '';
  const reported = stderr === '' ? '' : `\nthe fixture reported:\n${stderr.split('\n').slice(0, 12).join('\n')}`;
  return stored('traces-apm*', serviceOf(world), matches, description, summary, reported);
}

function holds(document: object, name: string): boolean {
  if (name in document) return true;
  return Object.entries(document).some(
    ([key, value]) => name.startsWith(`${key}.`) && typeof value === 'object' && value !== null && holds(value as object, name.slice(key.length + 1)),
  );
}

export async function storedMetric(world: ScenarioContext, name: string): Promise<void> {
  await stored<Record<string, unknown>>('metrics-apm.app.*', serviceOf(world), (document) => holds(document, name), `metric ${name}`);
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
