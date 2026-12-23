import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { describe, expect, it } from 'vitest';
import { DatabaseSystemSpanProcessor } from './database-system.processor.js';

async function exported(attributes: Record<string, string>): Promise<Record<string, unknown>> {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    spanProcessors: [new DatabaseSystemSpanProcessor(), new SimpleSpanProcessor({ exporter })],
  });
  provider.getTracer('spec').startSpan('query', { attributes }).end();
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
});
