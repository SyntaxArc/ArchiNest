import type { WorkflowType } from '../ports/temporal.types.js';

export function workflowTypeName(workflow: WorkflowType): string {
  return typeof workflow === 'string' ? workflow : workflow.name;
}
