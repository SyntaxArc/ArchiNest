import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { AuthConfigSection } from './auth.section.js';

describe('AuthConfigSection', () => {
  it('has the defaults of ArchiPy', () => {
    const section = new AuthConfigSection();

    expect(section.validate()).toEqual([]);
    expect(section.JWT).toMatchObject({ ALGORITHM: 'HS256', ACCESS_TOKEN_EXPIRES_IN: 3600, REFRESH_TOKEN_EXPIRES_IN: 86400 });
    expect(section.TOTP).toMatchObject({ LENGTH: 6, TIME_STEP: 30, EXPIRES_IN: 300, MAX_ATTEMPTS: 3 });
    expect(section.PASSWORD_POLICY).toMatchObject({ HASH_ITERATIONS: 600_000, MIN_LENGTH: 12, HISTORY_SIZE: 3 });
    expect(section.RATE_LIMITS).toMatchObject({ LOGIN: 5, TOTP: 3, PASSWORD_RESET: 3 });
  });

  it('is filled from AUTH__ variables', () => {
    const { AUTH } = BaseConfig.load({
      env: { AUTH__SECRET_KEY: 'k'.repeat(32), AUTH__JWT__LEEWAY: '5', AUTH__PASSWORD_POLICY__MIN_LENGTH: '16' },
    });

    expect(AUTH.SECRET_KEY).toHaveLength(32);
    expect(AUTH.JWT.LEEWAY).toBe(5);
    expect(AUTH.PASSWORD_POLICY.MIN_LENGTH).toBe(16);
  });

  it('hides its secrets', () => {
    const section = new AuthConfigSection();
    section.SECRET_KEY = 'signing-secret';
    section.TOTP.SECRET_KEY = 'totp-secret';

    expect(JSON.stringify(section)).not.toMatch(/signing-secret|totp-secret/);
    expect(inspect(section, { depth: 5 })).not.toMatch(/signing-secret|totp-secret/);
  });

  it('reports a short HMAC secret, but takes any key text for the other algorithms', () => {
    const section = new AuthConfigSection();
    section.SECRET_KEY = 'short';
    expect(section.validate()).toEqual(['AUTH__SECRET_KEY must be at least 32 characters']);

    section.JWT.ALGORITHM = 'RS256';
    expect(section.validate()).toEqual([]);
  });

  it('checks every nested section', () => {
    const load = (env: Record<string, string>) => () => BaseConfig.load({ env });

    expect(load({ AUTH__JWT__ALGORITHM: 'none' })).toThrow(/AUTH__JWT__ALGORITHM must be one of/);
    expect(load({ AUTH__JWT__ACCESS_TOKEN_EXPIRES_IN: '0' })).toThrow(/AUTH__JWT__ACCESS_TOKEN_EXPIRES_IN/);
    expect(load({ AUTH__TOTP__LENGTH: '4' })).toThrow(/AUTH__TOTP__LENGTH/);
    expect(load({ AUTH__TOTP__HASH_ALGORITHM: 'MD5' })).toThrow(/AUTH__TOTP__HASH_ALGORITHM/);
    expect(load({ AUTH__PASSWORD_POLICY__HISTORY_SIZE: '-1' })).toThrow(/AUTH__PASSWORD_POLICY__HISTORY_SIZE/);
    expect(load({ AUTH__RATE_LIMITS__LOGIN: '0' })).toThrow(/AUTH__RATE_LIMITS__LOGIN/);
  });
});
