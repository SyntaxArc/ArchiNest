import { AlwaysOffSampler, AlwaysOnSampler, ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace';
import type { Sampler } from '@opentelemetry/sdk-trace';
import { TracesSampler } from '@archinest/core';
import type { OtelConfigSection } from '@archinest/core';

export function createSampler(config: OtelConfigSection): Sampler {
  const ratio = config.TRACES_SAMPLE_RATIO;
  switch (config.TRACES_SAMPLER) {
    case TracesSampler.AlwaysOn:
      return new AlwaysOnSampler();
    case TracesSampler.AlwaysOff:
      return new AlwaysOffSampler();
    case TracesSampler.TraceIdRatio:
      return new TraceIdRatioBasedSampler(ratio);
    case TracesSampler.ParentBasedAlwaysOn:
      return new ParentBasedSampler({ root: new AlwaysOnSampler() });
    case TracesSampler.ParentBasedAlwaysOff:
      return new ParentBasedSampler({ root: new AlwaysOffSampler() });
    case TracesSampler.ParentBasedTraceIdRatio:
      return new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(ratio) });
  }
}
