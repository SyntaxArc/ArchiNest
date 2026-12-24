import { Workflow, WorkflowRun } from '../../src/workflow/decorators.js';

@Workflow()
export class Greeting {
  @WorkflowRun()
  async run(): Promise<string> {
    return 'hi';
  }
}
