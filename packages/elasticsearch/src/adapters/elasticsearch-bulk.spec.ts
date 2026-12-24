import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, DatabaseQueryError, ElasticsearchConfigSection, InvalidArgumentError } from '@archinest/core';
import { bulkOperations } from '../internal/bulk-operations.js';
import type { ElasticsearchBulkAction, ElasticsearchHit } from '../ports/elasticsearch.types.js';
import { ElasticsearchAdapter } from './elasticsearch.adapter.js';

const bulkRequests: { url: string; lines: unknown[] }[] = [];
let failedShards = 0;

const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (data: Buffer) => chunks.push(data));
  request.on('end', () => {
    const received = Buffer.concat(chunks);
    const body = (request.headers['content-encoding'] === 'gzip' ? gunzipSync(received) : received).toString();
    response.writeHead(200, { 'content-type': 'application/json', 'x-elastic-product': 'Elasticsearch' });
    const url = request.url ?? '';
    if (!url.includes('_bulk')) {
      const shards = { total: 2, successful: 2 - failedShards, skipped: 0, failed: failedShards };
      const hits = url.includes('scroll_id') || body.includes('scroll_id') ? [] : [{ _id: '1' }];
      response.end(JSON.stringify({ _scroll_id: 's', _shards: shards, hits: { hits } }));
      return;
    }
    const lines = body.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    bulkRequests.push({ url, lines });
    const items = lines
      .filter((line) => 'index' in line)
      .map((line) => ({ index: (line['index'] as { _id: string })._id === 'bad' ? { status: 409 } : { status: 201 } }));
    response.end(JSON.stringify({ errors: false, items }));
  });
});

function adapter(): ElasticsearchAdapter {
  const config = new ElasticsearchConfigSection();
  config.HOSTS = [`http://127.0.0.1:${(server.address() as AddressInfo).port}`];
  return new ElasticsearchAdapter(config);
}

function documents(...ids: string[]): ElasticsearchBulkAction[] {
  return ids.map((id) => ({ _index: 'i', _id: id, title: id }));
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterAll(() => {
  server.close();
  server.closeAllConnections();
});

beforeEach(() => {
  bulkRequests.length = 0;
  failedShards = 0;
});

describe('ElasticsearchAdapter bulk', () => {
  it('splits by action count', async () => {
    await expect(adapter().bulk(documents('a', 'b', 'c'), { chunkSize: 2 })).resolves.toEqual([3, []]);
    expect(bulkRequests.map((request) => request.lines.length)).toEqual([4, 2]);
  });

  it('splits by request bytes and sends an oversized action alone', async () => {
    await adapter().bulk(documents('a', 'b'), { maxChunkBytes: 1 });
    expect(bulkRequests).toHaveLength(2);
  });

  it('reads an async source and passes request parameters', async () => {
    async function* source(): AsyncIterable<ElasticsearchBulkAction> {
      yield* documents('a');
    }
    await adapter().bulk(source(), { index: 'i', pipeline: 'p', routing: 'r', timeout: '5s', refresh: true });
    const url = new URL(bulkRequests[0]?.url ?? '', 'http://localhost');
    expect(url.pathname).toBe('/i/_bulk');
    expect(Object.fromEntries(url.searchParams)).toEqual({ pipeline: 'p', routing: 'r', timeout: '5s', refresh: 'true' });
  });

  it('raises the first failed item unless asked to report failures', async () => {
    await expect(adapter().bulk(documents('a', 'bad'))).rejects.toThrow(ConflictError);
    await expect(adapter().bulk(documents('a', 'bad'), { raiseOnError: false })).resolves.toEqual([
      1,
      [{ index: { status: 409 } }],
    ]);
    await expect(adapter().bulk(documents('a', 'bad'), { raiseOnError: false, statsOnly: true })).resolves.toEqual([1, 1]);
  });

  it('refuses a chunk size that is not a positive integer', async () => {
    await expect(adapter().bulk(documents('a'), { chunkSize: 0 })).rejects.toThrow(InvalidArgumentError);
  });

  it('moves underscored metadata into the action line without the underscore', () => {
    const [header, source] = bulkOperations({
      _index: 'i',
      _id: '1',
      _routing: 'r',
      _version: 3,
      _version_type: 'external',
      _if_seq_no: 4,
      _if_primary_term: 5,
      _retry_on_conflict: 2,
      title: 't',
    });

    expect(header).toEqual({
      index: {
        _index: 'i',
        _id: '1',
        routing: 'r',
        version: 3,
        version_type: 'external',
        if_seq_no: 4,
        if_primary_term: 5,
        retry_on_conflict: 2,
      },
    });
    expect(source).toEqual({ title: 't' });
  });
});

describe('ElasticsearchAdapter scan', () => {
  async function scanned(): Promise<ElasticsearchHit[]> {
    const hits: ElasticsearchHit[] = [];
    for await (const hit of adapter().scan()) hits.push(hit);
    return hits;
  }

  it('returns the hits when every shard answered', async () => {
    await expect(scanned()).resolves.toEqual([{ _id: '1' }]);
  });

  it('fails instead of returning a partial result', async () => {
    failedShards = 1;
    await expect(scanned()).rejects.toThrow(DatabaseQueryError);
  });
});
