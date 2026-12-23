import { register } from 'node:module';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

const { loadObservabilityConfig } = await import('./sdk/load-config.js');
const { shutdownObservability, startObservability } = await import('./sdk/start.js');

const config = loadObservabilityConfig(process.env);
startObservability(config.OTEL, { app: config.APP });
process.once('beforeExit', () => { void shutdownObservability(); });
