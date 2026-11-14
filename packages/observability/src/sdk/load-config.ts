import { AppConfigSection, LoggingConfigSection, loadEnv } from '@archinest/core';
import type { EnvSource } from '@archinest/core';
import { ObservabilityConfigSection } from '../configs/observability.section.js';
import { applyStandardEnv } from './standard-env.js';

export class ObservabilityEnvConfig {
  APP = new AppConfigSection();
  LOGGING = new LoggingConfigSection();
  OTEL = new ObservabilityConfigSection();
}

export function loadObservabilityConfig(env: EnvSource): ObservabilityEnvConfig {
  const config = loadEnv(new ObservabilityEnvConfig(), env);
  if (config.OTEL.USE_STANDARD_ENV) applyStandardEnv(config.OTEL, env);
  return config;
}
