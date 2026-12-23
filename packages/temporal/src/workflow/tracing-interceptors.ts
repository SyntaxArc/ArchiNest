import { trace } from '@opentelemetry/api';
import {
  OpenTelemetryInboundInterceptor,
  OpenTelemetryInternalsInterceptor,
  OpenTelemetryOutboundInterceptor,
} from '@temporalio/interceptors-opentelemetry/workflow';
import { workflowInfo, type WorkflowInterceptorsFactory } from '@temporalio/workflow';

function mark(operation: 'process' | 'send', taskQueue: string): void {
  const span = trace.getActiveSpan();
  span?.setAttribute('messaging.system', 'temporal');
  span?.setAttribute('messaging.operation.type', operation);
  span?.setAttribute('messaging.destination.name', taskQueue);
}

export const interceptors: WorkflowInterceptorsFactory = () => ({
  inbound: [
    new OpenTelemetryInboundInterceptor(),
    {
      execute(input, next) {
        mark('process', workflowInfo().taskQueue);
        return next(input);
      },
      handleSignal(input, next) {
        mark('process', workflowInfo().taskQueue);
        return next(input);
      },
      handleUpdate(input, next) {
        mark('process', workflowInfo().taskQueue);
        return next(input);
      },
      validateUpdate(input, next) {
        mark('process', workflowInfo().taskQueue);
        next(input);
      },
      handleQuery(input, next) {
        mark('process', workflowInfo().taskQueue);
        return next(input);
      },
    },
  ],
  outbound: [
    new OpenTelemetryOutboundInterceptor(),
    {
      scheduleActivity(input, next) {
        mark('send', input.options.taskQueue ?? workflowInfo().taskQueue);
        return next(input);
      },
      startChildWorkflowExecution(input, next) {
        mark('send', input.options.taskQueue ?? workflowInfo().taskQueue);
        return next(input);
      },
    },
  ],
  internals: [new OpenTelemetryInternalsInterceptor()],
});
