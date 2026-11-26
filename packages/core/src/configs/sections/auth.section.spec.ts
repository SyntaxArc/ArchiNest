import { describe, expect, it } from 'vitest';
import { AuthConfigSection } from './auth.section.js';

describe('AuthConfigSection', () => {
  it('validates secret length, lifetimes and hash cost', () => {
    const section = new AuthConfigSection();
    expect(section.validate()).toEqual([]);

    section.JWT_SECRET_KEY = 'short';
    section.ACCESS_TOKEN_EXPIRES_IN_SECONDS = 0;
    section.REFRESH_TOKEN_EXPIRES_IN_SECONDS = 0;
    section.PASSWORD_MIN_LENGTH = 2;
    section.PASSWORD_HASH_COST = 1000;
    section.TOTP_DIGITS = 4;
    section.TOTP_PERIOD_SECONDS = 0;
    section.TOTP_WINDOW = -1;
    section.PASSWORD_HISTORY_COUNT = -1;

    expect(section.validate()).toHaveLength(9);
  });
});
