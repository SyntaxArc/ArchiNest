import { workflowDefaults } from '@archinest/temporal/workflow';

export async function Defaults(): Promise<number> {
  return workflowDefaults().startToCloseTimeout;
}
