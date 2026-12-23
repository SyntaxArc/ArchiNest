import { proxyActivities } from '@temporalio/workflow';
import type * as activities from './temporal_activities.js';

export async function GreetingWorkflow(name: string): Promise<number> {
  const { calculation_activity } = proxyActivities<typeof activities>({ startToCloseTimeout: '10s' });
  return calculation_activity(name.length, 1);
}
