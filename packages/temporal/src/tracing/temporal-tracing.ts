import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SpanKind } from '@opentelemetry/api';
import type { ClientInterceptors, WorkflowClientInterceptor } from '@temporalio/client';
import { OpenTelemetryActivityInboundInterceptor, OpenTelemetryActivityOutboundInterceptor, OpenTelemetryWorkflowClientInterceptor, makeWorkflowExporter } from '@temporalio/interceptors-opentelemetry';
import type { OpenTelemetryWorkflowExporter } from '@temporalio/interceptors-opentelemetry/workflow';
import type { ActivityInterceptorsFactory, InjectedSink, WorkerOptions } from '@temporalio/worker';
import type { OtelConfigSection } from '@archinest/core';
import { messagingActivityInterceptor, messagingClientInterceptor } from './messaging-interceptors.js';

export interface TemporalInterceptors {
  client?: WorkflowClientInterceptor[];
  activity?: ActivityInterceptorsFactory[];
  workflowModules?: string[];
}

export interface TemporalTracing {
  spanProcessor: { onEnd(span: never): void };
  resource: object;
}

interface TracingSwitches {
  otel?: OtelConfigSection;
  tracing?: TemporalTracing;
}

export function tracingEnabled({ otel, tracing }: TracingSwitches): boolean {
  if (otel !== undefined) return otel.IS_ENABLED && otel.TRACES_ENABLED;
  return tracing !== undefined;
}

export function clientInterceptors(custom: TemporalInterceptors | undefined, traced: boolean): ClientInterceptors {
  const workflow = [...(custom?.client ?? [])];
  if (traced) workflow.push(new OpenTelemetryWorkflowClientInterceptor(), messagingClientInterceptor);
  return { workflow };
}

export function workerTracingOptions(
  custom: TemporalInterceptors | undefined,
  traced: boolean,
  tracing: TemporalTracing | undefined,
): Pick<WorkerOptions, 'interceptors' | 'sinks'> {
  const activity = [...(custom?.activity ?? [])];
  const workflowModules = [...(custom?.workflowModules ?? [])];
  if (traced) {
    activity.push((context) => ({
      inbound: new OpenTelemetryActivityInboundInterceptor(context),
      outbound: new OpenTelemetryActivityOutboundInterceptor(context),
    }));
    activity.push(messagingActivityInterceptor);
  }
  const exported = traced && tracing !== undefined;
  if (exported) workflowModules.push(workflowInterceptorModule());
  return {
    interceptors: { activity, workflowModules },
    ...(exported ? { sinks: { exporter: workflowExporter(tracing) } } : {}),
  };
}

interface IsolateSpan {
  name: string;
  spanContext(): { traceId: string; spanId: string; traceFlags: number };
  parentSpanId?: string;
  instrumentationLibrary?: { name: string };
}

const ENTRY_SPAN = /^(RunWorkflow|HandleSignal|HandleUpdate|HandleQuery|ValidateUpdate):/;

function workflowExporter({ spanProcessor, resource }: TemporalTracing): InjectedSink<OpenTelemetryWorkflowExporter> {
  const onEnd = spanProcessor.onEnd.bind(spanProcessor) as (span: unknown) => void;
  const adapt = (span: IsolateSpan): void => {
    const { traceId, traceFlags } = span.spanContext();
    onEnd({
      ...span,
      ...(ENTRY_SPAN.test(span.name) ? { kind: SpanKind.CONSUMER } : {}),
      resource,
      instrumentationScope: span.instrumentationLibrary ?? { name: '@temporalio/interceptors-workflow' },
      parentSpanContext: span.parentSpanId === undefined ? undefined : { traceId, spanId: span.parentSpanId, traceFlags },
    });
  };
  const processor = { onEnd: adapt, onStart: () => undefined, forceFlush: () => Promise.resolve(), shutdown: () => Promise.resolve() };
  return makeWorkflowExporter(
    processor as unknown as Parameters<typeof makeWorkflowExporter>[0],
    resource as Parameters<typeof makeWorkflowExporter>[1],
  );
}

function workflowInterceptorModule(): string {
  return createRequire(fileURLToPath(import.meta.url)).resolve('../workflow/tracing-interceptors.js');
}
