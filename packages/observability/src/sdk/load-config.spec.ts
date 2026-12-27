import { describe, expect, it } from 'vitest';
import { loadObservabilityConfig } from './load-config.js';

describe('loadObservabilityConfig', () => {
  it('loads a full config from the environment it is given', async () => {
    const config = await loadObservabilityConfig({
      env: {
        APP_NAME: 'orders',
        LOGGING__JSON: 'true',
        OTEL__IS_ENABLED: 'true',
        OTEL__SENTRY_DSN: 'https://k@o1.ingest.sentry.io/2',
      },
    });

    expect(config.OTEL.SERVICE_NAME).toBe('orders');
    expect(config.LOGGING.JSON).toBe(true);
    expect(config.OTEL.IS_ENABLED).toBe(true);
    expect(config.OTEL.SENTRY_DSN).toBe('https://k@o1.ingest.sentry.io/2');
  });

  it('applies standard variables only when USE_STANDARD_ENV is on', async () => {
    const env = { APP_NAME: 'orders', OTEL_SERVICE_NAME: 'std' };

    expect((await loadObservabilityConfig({ env })).OTEL.SERVICE_NAME).toBe('orders');
    const standard = await loadObservabilityConfig({ env: { ...env, OTEL__USE_STANDARD_ENV: 'true' } });
    expect(standard.OTEL.SERVICE_NAME).toBe('std');
  });

  it('fails on invalid configuration', async () => {
    await expect(loadObservabilityConfig({ env: { OTEL__PROTOCOL: 'nope' } })).rejects.toThrow(/OTEL__PROTOCOL/);
  });
});
