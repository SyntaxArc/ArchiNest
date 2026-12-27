import { BaseConfig } from '@archinest/core';
import type { ConfigSources } from '@archinest/core';

export function loadObservabilityConfig(sources: ConfigSources = {}): Promise<BaseConfig> {
  return BaseConfig.loadAsync(sources);
}
