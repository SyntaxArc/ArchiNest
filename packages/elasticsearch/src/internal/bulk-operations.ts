import type { ElasticsearchBulkAction } from '../ports/elasticsearch.types.js';

const METADATA = ['_index', '_id', '_routing', 'routing', 'pipeline', 'if_seq_no', 'if_primary_term', 'version', 'version_type', 'retry_on_conflict', 'require_alias'];
const UPDATE_BODY = ['doc', 'script', 'upsert', 'doc_as_upsert', 'scripted_upsert', 'detect_noop', '_source'];

export function isRepeatable({ _op_type: operation = 'index', _id: id, script }: ElasticsearchBulkAction): boolean {
  if (operation === 'update') return script === undefined;
  return operation === 'delete' || id !== undefined;
}

export function bulkOperations(action: ElasticsearchBulkAction): Record<string, unknown>[] {
  const { _op_type: operation = 'index', ...fields } = action;
  const entries = Object.entries(fields);
  const header = { [operation]: Object.fromEntries(entries.filter(([name]) => METADATA.includes(name))) };
  if (operation === 'delete') return [header];
  const rest = entries.filter(([name]) => !METADATA.includes(name));
  if (operation === 'update') {
    return [header, Object.fromEntries(rest.filter(([name]) => UPDATE_BODY.includes(name)))];
  }
  return [header, fields._source ?? Object.fromEntries(rest)];
}
