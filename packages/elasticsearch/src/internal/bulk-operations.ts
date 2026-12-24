import type { ElasticsearchBulkAction } from '../ports/elasticsearch.types.js';

const UNDERSCORED = ['_routing', '_version', '_version_type', '_retry_on_conflict', '_if_seq_no', '_if_primary_term'];
const METADATA = ['_index', '_id', 'pipeline', 'require_alias', ...UNDERSCORED, ...UNDERSCORED.map((name) => name.slice(1))];
const UPDATE_BODY = ['doc', 'script', 'upsert', 'doc_as_upsert', 'scripted_upsert', 'detect_noop', '_source'];

export function isRepeatable({ _op_type: operation = 'index', _id: id, script }: ElasticsearchBulkAction): boolean {
  if (operation === 'update') return script === undefined;
  return operation === 'delete' || id !== undefined;
}

export function bulkOperations(action: ElasticsearchBulkAction): Record<string, unknown>[] {
  const { _op_type: operation = 'index', ...fields } = action;
  const entries = Object.entries(fields);
  const metadata = entries.filter(([name]) => METADATA.includes(name));
  const header = {
    [operation]: Object.fromEntries(metadata.map(([name, value]) => [UNDERSCORED.includes(name) ? name.slice(1) : name, value])),
  };
  if (operation === 'delete') return [header];
  const rest = entries.filter(([name]) => !METADATA.includes(name));
  if (operation === 'update') {
    return [header, Object.fromEntries(rest.filter(([name]) => UPDATE_BODY.includes(name)))];
  }
  return [header, fields._source ?? Object.fromEntries(rest)];
}

export interface BulkChunk {
  readonly operations: Record<string, unknown>[];
  readonly isRepeatable: boolean;
}

function byteLength(operations: Record<string, unknown>[]): number {
  return operations.reduce((total, line) => total + Buffer.byteLength(JSON.stringify(line)) + 1, 0);
}

export async function* bulkChunks(
  actions: Iterable<ElasticsearchBulkAction> | AsyncIterable<ElasticsearchBulkAction>,
  maxActions: number,
  maxBytes: number,
): AsyncIterable<BulkChunk> {
  let operations: Record<string, unknown>[] = [];
  let count = 0;
  let bytes = 0;
  let repeatable = true;
  for await (const action of actions) {
    const lines = bulkOperations(action);
    const size = byteLength(lines);
    if (count > 0 && (count >= maxActions || bytes + size > maxBytes)) {
      yield { operations, isRepeatable: repeatable };
      [operations, count, bytes, repeatable] = [[], 0, 0, true];
    }
    operations.push(...lines);
    count += 1;
    bytes += size;
    repeatable &&= isRepeatable(action);
  }
  if (count > 0) yield { operations, isRepeatable: repeatable };
}
