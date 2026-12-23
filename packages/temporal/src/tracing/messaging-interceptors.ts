import { SpanKind, trace } from '@opentelemetry/api';
import type { WorkflowClientInterceptor } from '@temporalio/client';
import type { ActivityInterceptorsFactory } from '@temporalio/worker';

export const messagingClientInterceptor: WorkflowClientInterceptor = {
  start(input, next) {
    markMessaging(input.options.taskQueue, 'send');
    return next(input);
  },
  signal(input, next) {
    markMessaging(undefined, 'send');
    return next(input);
  },
  query(input, next) {
    markMessaging(undefined, 'send');
    return next(input);
  },
  startUpdate(input, next) {
    markMessaging(undefined, 'send');
    return next(input);
  },
  startUpdateWithStart(input, next) {
    markMessaging(input.workflowStartOptions.taskQueue, 'send');
    return next(input);
  },
};

export const messagingActivityInterceptor: ActivityInterceptorsFactory = (context) => ({
  inbound: {
    execute(input, next) {
      markMessaging(context.info.taskQueue);
      markAsEntry();
      return next(input);
    },
  },
});

function markMessaging(taskQueue: string | undefined, operation: 'process' | 'send' = 'process'): void {
  const span = trace.getActiveSpan();
  span?.setAttribute('messaging.system', 'temporal');
  span?.setAttribute('messaging.operation.type', operation);
  if (taskQueue !== undefined) span?.setAttribute('messaging.destination.name', taskQueue);
}

function markAsEntry(): void {
  const span = trace.getActiveSpan();
  if (span !== undefined) Object.assign(span, { kind: SpanKind.CONSUMER });
}
