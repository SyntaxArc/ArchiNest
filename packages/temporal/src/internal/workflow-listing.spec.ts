import { Client } from '@temporalio/client';
import type { Connection } from '@temporalio/client';
import { describe, expect, it } from 'vitest';
import { listWorkflowExecutions } from './workflow-listing.js';

const execution = (runId: string): object => ({
  execution: { workflowId: `order-${runId}`, runId },
  type: { name: 'OrderWorkflow' },
  status: 2,
  historyLength: { toNumber: () => 3, low: 3, high: 0 },
  startTime: { nanos: 0 },
});

function clientWith(requests: string[]): Client {
  const pages = new Map([
    ['', { executions: [execution('a')], nextPageToken: Buffer.from('second') }],
    ['second', { executions: [execution('b')], nextPageToken: Buffer.alloc(0) }],
  ]);
  const workflowService = {
    listWorkflowExecutions: (request: { nextPageToken: Uint8Array }) => {
      const token = Buffer.from(request.nextPageToken).toString();
      requests.push(token);
      return Promise.resolve(pages.get(token));
    },
  };
  return new Client({ connection: { workflowService, plugins: [] } as unknown as Connection });
}

async function runIds(listing: AsyncIterable<{ runId: string }>): Promise<string[]> {
  const found: string[] = [];
  for await (const item of listing) found.push(item.runId);
  return found;
}

describe('listWorkflowExecutions', () => {
  it('reports the token of the following page and resumes from it', async () => {
    const requests: string[] = [];
    const client = clientWith(requests);

    const first = listWorkflowExecutions(client, { pageSize: 1, limit: 1 });
    expect(await runIds(first)).toEqual(['a']);
    const second = listWorkflowExecutions(client, { pageSize: 1, nextPageToken: first.nextPageToken ?? Buffer.alloc(0) });

    expect(await runIds(second)).toEqual(['b']);
    expect(second.nextPageToken).toBeUndefined();
    expect(requests).toEqual(['', 'second']);
  });
});
