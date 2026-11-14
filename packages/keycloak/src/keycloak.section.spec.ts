import { BaseConfig, buildConfig, ConfigError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { AuthConfigSection } from './security/auth.section.js';
import { KeycloakConfigSection } from './keycloak.section.js';

class AppConfig extends BaseConfig {
  KEYCLOAK = new KeycloakConfigSection();
  AUTH = new AuthConfigSection();
}

describe('KeycloakConfigSection', () => {
  it('has safe defaults and derives the issuer from the server url and realm', () => {
    const section = new KeycloakConfigSection();

    expect(section.validate()).toEqual([]);
    expect(section.ADMIN_CLIENT_ID).toBe('admin-cli');
    expect(section.JWKS_CACHE_TTL_SECONDS).toBe(3600);
    expect(section.VERIFY_SSL).toBe(true);
    expect(section.issuer).toBe('http://localhost:8080/realms/master');
  });

  it('strips trailing slashes and honours an explicit issuer', () => {
    const section = new KeycloakConfigSection();
    section.SERVER_URL = 'https://sso.example.com//';
    section.REALM = 'orders';

    expect(section.baseUrl).toBe('https://sso.example.com');
    expect(section.issuer).toBe('https://sso.example.com/realms/orders');

    section.EXPECTED_ISSUER = 'https://public.example.com/realms/orders';
    expect(section.issuer).toBe('https://public.example.com/realms/orders');
  });

  it('is loaded from SECTION__FIELD environment variables with type coercion', () => {
    const config = buildConfig(AppConfig, {
      KEYCLOAK__SERVER_URL: 'https://sso.example.com',
      KEYCLOAK__REALM: 'orders',
      KEYCLOAK__CLIENT_ID: 'orders-api',
      KEYCLOAK__CLIENT_SECRET: 's3cret',
      KEYCLOAK__TIMEOUT_SECONDS: '2.5',
      KEYCLOAK__VERIFY_SSL: 'false',
      KEYCLOAK__JWKS_CACHE_TTL_SECONDS: '60',
      KEYCLOAK__REMOTE_INTROSPECTION: 'true',
      AUTH__PASSWORD_MIN_LENGTH: '16',
    });

    expect(config.KEYCLOAK.SERVER_URL).toBe('https://sso.example.com');
    expect(config.KEYCLOAK.TIMEOUT_SECONDS).toBe(2.5);
    expect(config.KEYCLOAK.VERIFY_SSL).toBe(false);
    expect(config.KEYCLOAK.JWKS_CACHE_TTL_SECONDS).toBe(60);
    expect(config.KEYCLOAK.REMOTE_INTROSPECTION).toBe(true);
    expect(config.AUTH.PASSWORD_MIN_LENGTH).toBe(16);
  });

  it('rejects unknown fields and invalid values together', () => {
    const attempt = (): AppConfig =>
      buildConfig(AppConfig, {
        KEYCLOAK__SERVER_URL: 'ftp://nope',
        KEYCLOAK__TIMEOUT_SECONDS: '0',
        KEYCLOAK__NOPE: '1',
      });

    expect(attempt).toThrow(ConfigError);
    try {
      attempt();
    } catch (error) {
      const issues = (error as ConfigError).issues.join('\n');
      expect(issues).toContain('KEYCLOAK__SERVER_URL must use http or https');
      expect(issues).toContain('KEYCLOAK__TIMEOUT_SECONDS must be greater than 0');
      expect(issues).toContain('KEYCLOAK__NOPE does not match any config field');
    }
  });

  it.each([
    [{ SERVER_URL: 'not a url' }, 'KEYCLOAK__SERVER_URL must be a valid URL'],
    [{ REALM: ' ' }, 'KEYCLOAK__REALM must not be empty'],
    [{ MAX_RETRIES: -1 }, 'KEYCLOAK__MAX_RETRIES must be a non-negative integer'],
    [{ JWKS_CACHE_TTL_SECONDS: -1 }, 'KEYCLOAK__JWKS_CACHE_TTL_SECONDS must not be negative'],
    [{ TOKEN_LEEWAY_SECONDS: -1 }, 'KEYCLOAK__TOKEN_LEEWAY_SECONDS must not be negative'],
    [{ REMOTE_CACHE_TTL_SECONDS: -1 }, 'KEYCLOAK__REMOTE_CACHE_TTL_SECONDS must not be negative'],
    [{ CLIENT_CERT_FILE: '/tmp/c.pem' }, 'KEYCLOAK__CLIENT_CERT_FILE and KEYCLOAK__CLIENT_KEY_FILE must be set together'],
  ])('validates %o', (overrides, message) => {
    const section = Object.assign(new KeycloakConfigSection(), overrides);

    expect(section.validate()).toContain(message);
  });
});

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
