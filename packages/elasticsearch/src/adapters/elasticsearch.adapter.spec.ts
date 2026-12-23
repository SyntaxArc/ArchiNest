import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ElasticsearchConfigSection, InvalidArgumentError, RateLimitExceededError } from '@archinest/core';
import { bulkOperations } from '../internal/bulk-operations.js';
import { ElasticsearchAdapter } from './elasticsearch.adapter.js';

let status = 429;
let requests = 0;
const server = createServer((request, response) => {
  requests += 1;
  request.resume();
  response.writeHead(status, { 'content-type': 'application/json', 'x-elastic-product': 'Elasticsearch' });
  response.end(JSON.stringify({ found: false, error: { type: 'x' } }));
});

function adapter(changes: Partial<ElasticsearchConfigSection> = {}): ElasticsearchAdapter {
  const config = new ElasticsearchConfigSection();
  config.HOSTS = [`http://127.0.0.1:${(server.address() as AddressInfo).port}`];
  config.RETRY.MAX_RETRIES = 2;
  return new ElasticsearchAdapter(Object.assign(config, changes));
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterAll(() => {
  server.close();
  server.closeAllConnections();
});

beforeEach(() => {
  requests = 0;
  status = 429;
});

describe('ElasticsearchAdapter', () => {
  it('retries the configured statuses and maps the last answer', async () => {
    await expect(adapter().get('i', '1')).rejects.toThrow(RateLimitExceededError);
    expect(requests).toBe(3);
  });

  it('does not repeat an index without an id', async () => {
    await expect(adapter().index('i', {})).rejects.toThrow(RateLimitExceededError);
    expect(requests).toBe(1);
  });

  it('repeats a bulk request only when every action is safe to repeat', async () => {
    await expect(adapter().bulk([{ _index: 'i', _id: '1', title: 't' }])).rejects.toThrow(RateLimitExceededError);
    expect(requests).toBe(3);

    requests = 0;
    await expect(adapter().bulk([{ _index: 'i', _id: '1' }, { _index: 'i', title: 't' }])).rejects.toThrow(RateLimitExceededError);
    expect(requests).toBe(1);

    requests = 0;
    const script = { source: 'ctx._source.views += 1' };
    await expect(adapter().bulk([{ _op_type: 'update', _index: 'i', _id: '1', script }])).rejects.toThrow(RateLimitExceededError);
    expect(requests).toBe(1);
  });

  it('returns the body of an ignored status', async () => {
    status = 404;
    await expect(adapter({ IGNORE_STATUS: [404] }).get('i', '1')).resolves.toMatchObject({ found: false });
  });

  it('refuses a field given both in the body and as an option', async () => {
    await expect(adapter().search('i', { size: 1 }, { size: 2 })).rejects.toThrow(InvalidArgumentError);
  });
});

describe('bulkOperations', () => {
  it('splits an action into its header and document', () => {
    expect(bulkOperations({ _index: 'i', _id: '1', title: 't' })).toEqual([{ index: { _index: 'i', _id: '1' } }, { title: 't' }]);
    expect(bulkOperations({ _op_type: 'update', _index: 'i', _id: '1', doc: { a: 1 } })[1]).toEqual({ doc: { a: 1 } });
    expect(bulkOperations({ _op_type: 'delete', _index: 'i', _id: '1' })).toEqual([{ delete: { _index: 'i', _id: '1' } }]);
  });
});
