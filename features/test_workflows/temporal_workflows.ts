import { BaseWorkflow } from '@archinest/temporal/workflow';
import {
  ApplicationFailure,
  condition,
  defineQuery,
  defineSignal,
  defineUpdate,
  executeChild,
  proxyActivities,
  setHandler,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type * as activities from './temporal_activities.js';

const quick = proxyActivities<typeof activities>({ startToCloseTimeout: '10s' });
const paying = proxyActivities<typeof activities>({
  startToCloseTimeout: '10s',
  retry: { maximumAttempts: 4, initialInterval: 100, backoffCoefficient: 1 },
});
const shipping = proxyActivities<typeof activities>({ startToCloseTimeout: '10s', retry: { maximumAttempts: 1 } });

export async function GreetingWorkflow(name: string): Promise<string> {
  return quick.greeting_activity(name);
}

const updateCounter = defineSignal<[number]>('update_counter');
const setStatus = defineSignal<[string]>('set_status');
const complete = defineSignal('complete');
const getCounter = defineQuery<number>('get_counter');
const getStatus = defineQuery<string>('get_status');

export async function SignalQueryWorkflow(): Promise<{ counter: number; status: string; completed: boolean }> {
  let counter = 0;
  let status = 'initialized';
  let completed = false;
  setHandler(updateCounter, (value) => {
    counter += value;
  });
  setHandler(setStatus, (value) => {
    status = value;
  });
  setHandler(complete, () => {
    completed = true;
  });
  setHandler(getCounter, () => counter);
  setHandler(getStatus, () => status);
  await condition(() => completed, '30s');
  return { counter, status, completed };
}

export async function TimeoutWorkflow(seconds: number): Promise<string> {
  await sleep(seconds * 1000);
  return `Completed after ${seconds} seconds`;
}

export async function RetryWorkflow(shouldFail: boolean, maximumAttempts = 3): Promise<string> {
  const failing = proxyActivities<typeof activities>({
    startToCloseTimeout: '10s',
    retry: { maximumAttempts, initialInterval: '1s', maximumInterval: '5s', backoffCoefficient: 2 },
  });
  try {
    return await failing.failing_activity(shouldFail);
  } catch (error) {
    return `Activity failed after retries: ${String(error)}`;
  }
}

export async function ScheduledWorkflow(message = 'scheduled'): Promise<string> {
  return `Scheduled workflow ${workflowInfo().workflowId} executed: ${message}`;
}

export async function DataProcessingWorkflow(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  return quick.data_processing_activity(data);
}

export async function LongRunningWorkflow(seconds: number): Promise<string> {
  const { long_running_activity } = proxyActivities<typeof activities>({
    startToCloseTimeout: (seconds + 10) * 1000,
    heartbeatTimeout: '5s',
  });
  return long_running_activity(seconds);
}

export async function ConcurrentActivitiesWorkflow(names: string[]): Promise<string[]> {
  return Promise.all(names.map((name) => quick.greeting_activity(name)));
}

export async function NotificationWorkflow(orderId: string): Promise<string> {
  return quick.notify_customer(orderId);
}

interface Order {
  order_id: string;
  payment_succeeds_on_attempt?: number;
  fail_shipping?: boolean;
  require_approval?: boolean;
}

export interface SagaState {
  status: string;
  steps: string[];
  compensations: string[];
  notes: string[];
}

const approve = defineSignal('approve');
const cancel = defineSignal('cancel');
const getState = defineQuery<SagaState>('get_state');
const addNote = defineUpdate<number, [string]>('add_note');

export async function OrderSagaWorkflow(order: Order): Promise<SagaState> {
  const state: SagaState = { status: 'running', steps: [], compensations: [], notes: [] };
  let approved = false;
  let cancelled = false;
  setHandler(approve, () => {
    approved = true;
  });
  setHandler(cancel, () => {
    cancelled = true;
  });
  setHandler(getState, () => state);
  setHandler(addNote, (note) => state.notes.push(note), {
    validator: (note: string) => {
      if (note.trim() === '') throw new Error('note must not be blank');
    },
  });
  const orderId = order.order_id;
  try {
    await quick.reserve_inventory(orderId);
    state.steps.push('reserve_inventory');
    await paying.charge_payment(orderId, order.payment_succeeds_on_attempt ?? 1);
    state.steps.push('charge_payment');
    if (order.require_approval === true) {
      await condition(() => approved || cancelled, '30s');
      if (cancelled) throw ApplicationFailure.nonRetryable('order cancelled');
    }
    await shipping.ship_order(orderId, order.fail_shipping ?? false);
    state.steps.push('ship_order');
    await executeChild(NotificationWorkflow, { args: [orderId], workflowId: `${workflowInfo().workflowId}-notify` });
    state.steps.push('notify_customer');
    state.status = 'completed';
  } catch {
    if (state.steps.includes('charge_payment')) {
      await quick.refund_payment(orderId);
      state.compensations.push('refund_payment');
    }
    if (state.steps.includes('reserve_inventory')) {
      await quick.release_inventory(orderId);
      state.compensations.push('release_inventory');
    }
    state.status = 'compensated';
  }
  return state;
}

class Greeting extends BaseWorkflow<string, string> {
  run(name: string): Promise<string> {
    return this.executeActivityWithRetry<string>('greeting_activity', name);
  }
}

export async function BaseGreetingWorkflow(name: string): Promise<string> {
  return new Greeting().run(name);
}

export async function EchoOrderWorkflow(order: unknown): Promise<unknown> {
  return order;
}

export async function ValueErrorWorkflow(): Promise<void> {
  throw new RangeError('invalid order');
}

export async function DailyReminderWorkflow(days: number): Promise<string> {
  await sleep(days * 86_400_000);
  return `reminded after ${days} days`;
}
