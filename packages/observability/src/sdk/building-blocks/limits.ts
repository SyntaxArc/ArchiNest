import type { ViewOptions } from '@opentelemetry/sdk-metrics';
import type { SpanLimits } from '@opentelemetry/sdk-trace';
import type { OtelConfigSection } from '@archinest/core';

interface BatchOptions {
  scheduledDelayMillis: number;
  exportTimeoutMillis: number;
  maxQueueSize: number;
  maxExportBatchSize: number;
}

export function batchOptions(config: OtelConfigSection, kind: 'SPAN' | 'LOG'): BatchOptions {
  return {
    scheduledDelayMillis: config[`${kind}_BATCH_SCHEDULE_DELAY_MS`],
    exportTimeoutMillis: config[`${kind}_BATCH_EXPORT_TIMEOUT_MS`],
    maxQueueSize: config[`${kind}_BATCH_MAX_QUEUE_SIZE`],
    maxExportBatchSize: config[`${kind}_BATCH_MAX_EXPORT_BATCH_SIZE`],
  };
}

export function spanLimits(config: OtelConfigSection): SpanLimits {
  const limits: SpanLimits = {
    attributeCountLimit: config.SPAN_ATTRIBUTE_COUNT_LIMIT ?? config.ATTRIBUTE_COUNT_LIMIT,
    attributeValueLengthLimit: config.SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT ?? config.ATTRIBUTE_VALUE_LENGTH_LIMIT,
    attributePerEventCountLimit: config.ATTRIBUTE_COUNT_LIMIT,
    attributePerLinkCountLimit: config.ATTRIBUTE_COUNT_LIMIT,
    eventCountLimit: config.SPAN_EVENT_COUNT_LIMIT,
    linkCountLimit: config.SPAN_LINK_COUNT_LIMIT,
  };
  return Object.fromEntries(Object.entries(limits).filter(([, value]) => value !== undefined));
}

export function metricViews(config: OtelConfigSection): ViewOptions[] {
  const limit = config.METRICS_CARDINALITY_LIMIT;
  return limit === undefined ? [] : [{ instrumentName: '*', aggregationCardinalityLimit: limit }];
}
