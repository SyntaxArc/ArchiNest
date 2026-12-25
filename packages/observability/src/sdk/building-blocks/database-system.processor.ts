import type { Span, SpanProcessor } from '@opentelemetry/sdk-trace';

const PREVIOUS_NAMES: Readonly<Record<string, string>> = {
  'actian.ingres': 'ingres',
  'aws.dynamodb': 'dynamodb',
  'aws.redshift': 'redshift',
  'azure.cosmosdb': 'cosmosdb',
  firebirdsql: 'firebird',
  'gcp.spanner': 'spanner',
  h2database: 'h2',
  'ibm.db2': 'db2',
  'ibm.informix': 'informix',
  'ibm.netezza': 'netezza',
  'intersystems.cache': 'intersystems_cache',
  'microsoft.sql_server': 'mssql',
  'oracle.db': 'oracle',
  'sap.hana': 'hanadb',
  'sap.maxdb': 'maxdb',
};

const TYPEORM_SCOPE = '@opentelemetry/instrumentation-typeorm';

const TYPEORM_DRIVERS: Readonly<Record<string, string>> = {
  'better-sqlite3': 'sqlite',
  mssql: 'microsoft.sql_server',
  oracle: 'oracle.db',
  postgres: 'postgresql',
};

function correctTypeOrmSpan(span: Span): void {
  const driver = span.attributes['db.system.name'];
  const system = typeof driver === 'string' ? TYPEORM_DRIVERS[driver] : undefined;
  if (system !== undefined) span.setAttribute('db.system.name', system);
  const text = span.attributes['db.query.text'];
  if (typeof text === 'string' && text.startsWith('{')) delete span.attributes['db.query.text'];
}

export class DatabaseSystemSpanProcessor implements SpanProcessor {
  onStart(): void {}

  onEnding(span: Span): void {
    if (span.instrumentationScope.name === TYPEORM_SCOPE) correctTypeOrmSpan(span);
    const name = span.attributes['db.system.name'];
    if (typeof name !== 'string' || span.attributes['db.system'] !== undefined) return;
    span.setAttribute('db.system', PREVIOUS_NAMES[name] ?? name);
  }

  onEnd(): void {}

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
