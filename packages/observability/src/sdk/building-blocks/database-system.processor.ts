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

export class DatabaseSystemSpanProcessor implements SpanProcessor {
  onStart(): void {}

  onEnding(span: Span): void {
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
