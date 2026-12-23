import { describe, expect, it } from 'vitest';
import { TemporalConfigSection } from './temporal.section.js';

describe('TemporalConfigSection', () => {
  it('accepts its defaults', () => {
    expect(new TemporalConfigSection().validate()).toEqual([]);
  });

  it('reports values that the SDK would reject later', () => {
    const section = new TemporalConfigSection();
    section.PORT = 70_000;
    section.TLS.CLIENT_CERT = '/certs/client.pem';
    section.WORKFLOW.RUN_TIMEOUT = 20;
    section.WORKFLOW.EXECUTION_TIMEOUT = 10;
    section.KEEP_ALIVE.TIMEOUT_MS = section.KEEP_ALIVE.INTERVAL_MS;

    expect(section.validate()).toEqual([
      'TEMPORAL__PORT must be at most 65535',
      'TEMPORAL__KEEP_ALIVE__TIMEOUT_MS must be below INTERVAL_MS',
      'TEMPORAL__WORKFLOW__RUN_TIMEOUT must not exceed EXECUTION_TIMEOUT',
      'TEMPORAL__TLS__CLIENT_CERT and CLIENT_KEY must be set together',
    ]);
  });

  it('keeps the API key and the RPC metadata out of serialized output', () => {
    const section = new TemporalConfigSection();
    section.API_KEY = 'secret-key';
    section.RPC_METADATA = { authorization: 'secret-token' };

    expect(JSON.stringify(section)).not.toContain('secret');
  });
});
