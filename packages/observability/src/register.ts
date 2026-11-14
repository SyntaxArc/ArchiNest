import { register } from 'node:module';
import { loadObservabilityConfig } from './sdk/load-config.js';
import { shutdownObservability, startObservability } from './sdk/start.js';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

const config = loadObservabilityConfig(process.env);
startObservability(config.OTEL, { app: config.APP });
process.once('beforeExit', () => {
  void shutdownObservability();
});
