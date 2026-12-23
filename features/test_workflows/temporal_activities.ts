import { setTimeout as sleep } from 'node:timers/promises';
import { activityInfo, heartbeat } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';

export async function greeting_activity(name: string): Promise<string> {
  await sleep(100);
  return `Hello, ${name}!`;
}

export async function calculation_activity(a: number, b: number): Promise<number> {
  await sleep(100);
  return a + b;
}

export async function data_processing_activity(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  await sleep(200);
  return { original: data, processed: true, item_count: Object.keys(data).length, keys: Object.keys(data) };
}

export async function long_running_activity(seconds: number): Promise<string> {
  for (let step = 0; step < seconds; step += 1) {
    heartbeat(`Progress: ${step + 1}/${seconds}`);
    await sleep(1000);
  }
  return `Completed after ${seconds} seconds`;
}

export async function failing_activity(shouldFail: boolean): Promise<string> {
  await sleep(100);
  if (shouldFail) throw new Error('Activity intentionally failed for testing');
  return 'Activity completed successfully';
}

export async function reserve_inventory(orderId: string): Promise<string> {
  await sleep(50);
  return `reserved:${orderId}`;
}

export async function release_inventory(orderId: string): Promise<string> {
  await sleep(50);
  return `released:${orderId}`;
}

export async function charge_payment(orderId: string, succeedOnAttempt: number): Promise<string> {
  await sleep(50);
  const { attempt } = activityInfo();
  if (attempt < succeedOnAttempt) throw new Error(`payment gateway unavailable (attempt ${attempt})`);
  return `charged:${orderId}`;
}

export async function refund_payment(orderId: string): Promise<string> {
  await sleep(50);
  return `refunded:${orderId}`;
}

export async function ship_order(orderId: string, shouldFail: boolean): Promise<string> {
  await sleep(50);
  if (shouldFail) throw ApplicationFailure.nonRetryable('carrier rejected the parcel');
  return `shipped:${orderId}`;
}

export async function notify_customer(orderId: string): Promise<string> {
  await sleep(50);
  return `notified:${orderId}`;
}
