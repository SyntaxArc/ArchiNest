import { Workflow, WorkflowRun } from '../../src/workflow/decorators.js';

@Workflow({ name: 'billing.invoice' })
export class Invoice {
  @WorkflowRun()
  async run(): Promise<number> {
    return 1;
  }
}
