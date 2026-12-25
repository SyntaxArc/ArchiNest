import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { describe, expect, it } from 'vitest';
import { DatabaseSystemSpanProcessor } from './database-system.processor.js';

async function exported(attributes: Record<string, string>, scope = 'spec'): Promise<Record<string, unknown>> {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [new DatabaseSystemSpanProcessor(), new SimpleSpanProcessor({ exporter })],
  });
  provider.getTracer(scope).startSpan('query', { attributes }).end();
  await provider.forceFlush();
  const [span] = exporter.getFinishedSpans();
  await provider.shutdown();
  return span?.attributes ?? {};
}

describe('DatabaseSystemSpanProcessor', () => {
  it('adds the older attribute next to the stable one', async () => {
    expect(await exported({ 'db.system.name': 'postgresql' })).toEqual({
      'db.system.name': 'postgresql',
      'db.system': 'postgresql',
    });
  });

  it('uses the older value where the two conventions differ', async () => {
    expect((await exported({ 'db.system.name': 'microsoft.sql_server' }))['db.system']).toBe('mssql');
  });

  it('keeps an older attribute that is already set and ignores other spans', async () => {
    expect((await exported({ 'db.system.name': 'mysql', 'db.system': 'starrocks' }))['db.system']).toBe('starrocks');
    expect(await exported({ 'http.request.method': 'GET' })).toEqual({ 'http.request.method': 'GET' });
  });

  it('names the database instead of the TypeORM driver', async () => {
    const scope = '@opentelemetry/instrumentation-typeorm';
    const sqlite = await exported({ 'db.system.name': 'better-sqlite3', 'db.query.text': 'SELECT 1' }, scope);
    expect(sqlite).toEqual({ 'db.system.name': 'sqlite', 'db.system': 'sqlite', 'db.query.text': 'SELECT 1' });
    expect((await exported({ 'db.system.name': 'postgres' }, scope))['db.system.name']).toBe('postgresql');
    expect((await exported({ 'db.system.name': 'mssql' }, scope))['db.system']).toBe('mssql');
  });

  it('drops the entity and filter values TypeORM spans report as query text', async () => {
    const attributes = { 'db.operation.name': 'insert', 'db.query.text': '{"entity":{"email":"ada@example.com"}}' };
    expect(await exported(attributes, '@opentelemetry/instrumentation-typeorm')).toEqual({ 'db.operation.name': 'insert' });
    expect(await exported(attributes)).toEqual(attributes);
  });
});
