import { BaseConfig, OtelConfigSection } from '@archinest/core';
import type { ConfigSources } from '@archinest/core';
import { applyStandardEnv } from './standard-env.js';

export async function loadObservabilityConfig(sources: ConfigSources = {}): Promise<BaseConfig> {
  const config = await BaseConfig.loadAsync(sources);
  if (config.OTEL.USE_STANDARD_ENV) {
    const defaults = Object.assign(new OtelConfigSection(), { SERVICE_NAME: config.APP_NAME });
    applyStandardEnv(config.OTEL, sources.env ?? process.env, defaults);
  }
  return config;
}
