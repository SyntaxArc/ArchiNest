import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { KeycloakConfigSection } from './keycloak.section.js';

const load = (env: Record<string, string>): KeycloakConfigSection => BaseConfig.load({ env }).KEYCLOAK;

describe('KeycloakConfigSection', () => {
  it('has safe defaults and derives the issuer from the server url and realm', () => {
    const section = new KeycloakConfigSection();

    expect(section.validate()).toEqual([]);
    expect(section.ADMIN).toMatchObject({ IS_ENABLED: false, REALM_NAME: 'master', CLIENT_ID: 'admin-cli' });
    expect(section.TOKEN_VALIDATION.IS_REMOTE_ENABLED).toBe(true);
    expect(section.JWKS_CACHE_TTL_SECONDS).toBe(3600);
    expect(section.TLS.VERIFY_SSL).toBe(true);
    expect(section.issuer).toBe('http://localhost:8080/realms/master');
  });

  it('strips trailing slashes and honours an explicit issuer', () => {
    const section = new KeycloakConfigSection();
    section.SERVER_URL = 'https://sso.example.com//';
    section.REALM_NAME = 'orders';

    expect(section.baseUrl).toBe('https://sso.example.com');
    expect(section.issuer).toBe('https://sso.example.com/realms/orders');

    section.TOKEN_VALIDATION.EXPECTED_ISSUER = 'https://public.example.com/realms/orders';
    expect(section.issuer).toBe('https://public.example.com/realms/orders');
  });

  it('is filled from KEYCLOAK__ variables', () => {
    const section = load({
      KEYCLOAK__SERVER_URL: 'https://sso.example.com',
      KEYCLOAK__REALM_NAME: 'orders',
      KEYCLOAK__CLIENT_SECRET_KEY: 's3cret',
      KEYCLOAK__TIMEOUT: '2.5',
      KEYCLOAK__TOKEN_VALIDATION__IS_REMOTE_ENABLED: 'false',
      KEYCLOAK__CUSTOM_HEADERS: 'x-tenant=a',
    });

    expect(section).toMatchObject({ SERVER_URL: 'https://sso.example.com', REALM_NAME: 'orders', TIMEOUT: 2.5 });
    expect(section.CLIENT_SECRET_KEY).toBe('s3cret');
    expect(section.TOKEN_VALIDATION.IS_REMOTE_ENABLED).toBe(false);
    expect(section.CUSTOM_HEADERS).toEqual({ 'x-tenant': 'a' });
  });

  it.each([
    ['false', false],
    ['true', true],
    ['/etc/ssl/ca.pem', '/etc/ssl/ca.pem'],
  ])('reads TLS__VERIFY_SSL=%s', (text, expected) => {
    expect(load({ KEYCLOAK__TLS__VERIFY_SSL: text }).TLS.VERIFY_SSL).toBe(expected);
  });

  it('hides its secrets', () => {
    const section = load({
      KEYCLOAK__CLIENT_SECRET_KEY: 'hidden-1',
      KEYCLOAK__ADMIN__PASSWORD: 'hidden-2',
      KEYCLOAK__ADMIN__CLIENT_SECRET_KEY: 'hidden-3',
    });

    expect(`${JSON.stringify(section)}${inspect(section, { depth: 5 })}`).not.toContain('hidden-');
  });

  it.each([
    [{ SERVER_URL: 'not a url' }, 'KEYCLOAK__SERVER_URL must be a valid URL'],
    [{ SERVER_URL: 'ftp://nope' }, 'KEYCLOAK__SERVER_URL must use http or https'],
    [{ REALM_NAME: ' ' }, 'KEYCLOAK__REALM_NAME must not be empty'],
    [{ TIMEOUT: 0 }, 'KEYCLOAK__TIMEOUT must be greater than 0'],
    [{ MAX_RETRIES: -1 }, 'KEYCLOAK__MAX_RETRIES must be an integer of at least 0'],
    [{ JWKS_CACHE_TTL_SECONDS: -1 }, 'KEYCLOAK__JWKS_CACHE_TTL_SECONDS must not be negative'],
    [{ REMOTE_CACHE_TTL_SECONDS: -1 }, 'KEYCLOAK__REMOTE_CACHE_TTL_SECONDS must not be negative'],
  ])('validates %o', (overrides, message) => {
    expect(Object.assign(new KeycloakConfigSection(), overrides).validate()).toContain(message);
  });

  it('validates the nested sections', () => {
    expect(() => load({ KEYCLOAK__TOKEN_VALIDATION__LEEWAY_SECONDS: '-1' })).toThrow(/TOKEN_VALIDATION__LEEWAY_SECONDS/);
    expect(() => load({ KEYCLOAK__TLS__CLIENT_KEY_FILE: '/k.pem' })).toThrow(/CLIENT_KEY_FILE requires KEYCLOAK__TLS__CLIENT_CERT_FILE/);
    expect(() => load({ KEYCLOAK__NOPE: '1' })).toThrow(/KEYCLOAK__NOPE does not match any config field/);
  });
});
