import { ElasticsearchConfigSection } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { clientOptions } from './client-options.js';

describe('elasticsearch TLS options', () => {
  it('treats TLS.VERSION as the lowest accepted version', () => {
    const config = new ElasticsearchConfigSection();
    config.TLS.VERSION = 'TLSv1_2';

    expect(clientOptions(config).tls).toEqual({ rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  });

  it('adds the options of TLS.CONTEXT and keeps them out of printed configuration', () => {
    const config = new ElasticsearchConfigSection();
    config.TLS.CONTEXT = { servername: 'search.internal', ciphers: 'TLS_AES_256_GCM_SHA384' };

    expect(clientOptions(config).tls).toMatchObject({ servername: 'search.internal', rejectUnauthorized: true });
    expect(JSON.stringify(config.TLS)).not.toContain('search.internal');
  });
});
