import { describe, expect, it } from 'vitest';
import { buildPostgresUrl } from './postgres-url.js';

const base = { HOST: 'db.internal', PORT: 5433, USERNAME: 'svc', PASSWORD: 'pw', DATABASE: 'orders' };

describe('buildPostgresUrl', () => {
  it('assembles a connection string from the config section', () => {
    expect(buildPostgresUrl(base)).toBe('postgresql://svc:pw@db.internal:5433/orders');
  });

  it('percent-encodes reserved characters in credentials', () => {
    expect(buildPostgresUrl({ ...base, USERNAME: 'a@b', PASSWORD: 'p/w:#?' })).toBe(
      'postgresql://a%40b:p%2Fw%3A%23%3F@db.internal:5433/orders',
    );
  });

  it('omits the password separator when there is no password', () => {
    expect(buildPostgresUrl({ ...base, PASSWORD: '' })).toBe('postgresql://svc@db.internal:5433/orders');
  });
});
