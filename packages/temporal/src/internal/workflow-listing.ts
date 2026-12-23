import type { Client, WorkflowClient, WorkflowExecutionInfo } from '@temporalio/client';
import type { ListWorkflowsOptions, WorkflowListing } from '../ports/temporal.types.js';
import { mapTemporalError } from './error-mapping.js';

type ListRequest = Parameters<WorkflowClient['workflowService']['listWorkflowExecutions']>[0];
type ListResponse = Awaited<ReturnType<WorkflowClient['workflowService']['listWorkflowExecutions']>>;

export function listWorkflowExecutions(client: Client, options: ListWorkflowsOptions): WorkflowListing {
  const { query, pageSize = 100, limit, nextPageToken } = options;
  let resume = nextPageToken;
  let following = nextPageToken;
  const service = client.workflow.workflowService;
  const paged = Object.create(service) as typeof service;
  Object.defineProperty(paged, 'listWorkflowExecutions', {
    value: async (request: ListRequest): Promise<ListResponse> => {
      const response = await service.listWorkflowExecutions(
        resume === undefined ? request : { ...request, nextPageToken: resume },
      );
      resume = undefined;
      following = response.nextPageToken?.length ? response.nextPageToken : undefined;
      return response;
    },
  });
  const workflows = Object.create(client.workflow, { workflowService: { value: paged } }) as WorkflowClient;

  async function* executions(): AsyncGenerator<WorkflowExecutionInfo> {
    if (limit === 0) return;
    let count = 0;
    try {
      for await (const execution of workflows.list({ pageSize, ...(query === undefined ? {} : { query }) })) {
        yield execution;
        count += 1;
        if (count === limit) return;
      }
    } catch (error) {
      throw mapTemporalError(error, 'iterWorkflows', undefined);
    }
  }

  const iterator = executions();
  return {
    get nextPageToken() {
      return following;
    },
    [Symbol.asyncIterator]: () => iterator,
  };
}
