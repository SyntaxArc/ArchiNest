import { workflowDefaults } from '@archinest/temporal/workflow';

export async function Defaults(): Promise<number | undefined> {
  return workflowDefaults().executionTimeout;
}
