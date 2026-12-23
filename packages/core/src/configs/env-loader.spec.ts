import { describe, expect, it } from 'vitest';
import { BaseConfig } from './base.config.js';
import { ConfigError, buildConfig, loadEnv } from './env-loader.js';
import { EnvironmentType, RedisMode } from './sections/index.js';

class TestConfig extends BaseConfig {}

describe('buildConfig', () => {
  it('returns the section defaults when the environment is empty', () => {
    const config = buildConfig(TestConfig, {});

    expect(config.POSTGRES.HOST).toBe('localhost');
    expect(config.POSTGRES.PORT).toBe(5432);
    expect(config.HTTP.SERVE_PORT).toBe(3000);
    expect(config.APP.ENVIRONMENT).toBe('local');
    expect(config.LOGGING.LEVEL).toBe('info');
    expect(config.KEYCLOAK.REALM).toBe('master');
    expect(config.AUTH.PASSWORD_MIN_LENGTH).toBe(12);
    expect(config.REDIS.HOST).toBe('localhost');
    expect(config.REDIS.MODE).toBe(RedisMode.Standalone);
    expect(config.OTEL.IS_ENABLED).toBe(false);
  });

  it('maps SECTION__FIELD variables onto the nested sections', () => {
    const config = buildConfig(TestConfig, {
      APP__NAME: 'billing',
      HTTP__SERVE_PORT: '8080',
      POSTGRES__HOST: 'db.internal',
      POSTGRES__PASSWORD: 's3cret',
    });

    expect(config.APP.NAME).toBe('billing');
    expect(config.HTTP.SERVE_PORT).toBe(8080);
    expect(config.POSTGRES.HOST).toBe('db.internal');
    expect(config.POSTGRES.PASSWORD).toBe('s3cret');
  });

  it('coerces booleans using the type of the default value', () => {
    expect(buildConfig(TestConfig, { HTTP__RELOAD: 'true' }).HTTP.RELOAD).toBe(true);
    expect(buildConfig(TestConfig, { LOGGING__JSON: '1' }).LOGGING.JSON).toBe(true);
    expect(buildConfig(TestConfig, { HTTP__RELOAD: 'off' }).HTTP.RELOAD).toBe(false);
  });

  it('ignores variables that do not belong to a section', () => {
    const config = buildConfig(TestConfig, {
      PATH: '/usr/bin',
      UNKNOWN__THING: 'x',
      __WEIRD: 'y',
      HTTP__: 'z',
    });

    expect(config.HTTP.SERVE_PORT).toBe(3000);
  });

  it('runs customize after the environment has been applied', () => {
    class CustomConfig extends BaseConfig {
      override customize(): void {
        this.HTTP.RELOAD = this.APP.ENVIRONMENT === EnvironmentType.Local;
        this.HTTP.PROJECT_NAME = `${this.APP.NAME}-http`;
      }
    }

    expect(buildConfig(CustomConfig, { APP__NAME: 'x' }).HTTP.PROJECT_NAME).toBe('x-http');
    expect(buildConfig(CustomConfig, {}).HTTP.RELOAD).toBe(true);
    expect(buildConfig(CustomConfig, { APP__ENVIRONMENT: 'production' }).HTTP.RELOAD).toBe(false);
  });

  it('does not mutate shared state between builds', () => {
    buildConfig(TestConfig, { POSTGRES__HOST: 'first' });

    expect(buildConfig(TestConfig, {}).POSTGRES.HOST).toBe('localhost');
  });
});

describe('loadEnv validation', () => {
  it('reports every problem in a single ConfigError', () => {
    const attempt = (): TestConfig =>
      buildConfig(TestConfig, {
        POSTGRES__PORT: 'abc',
        HTTP__RELOAD: 'maybe',
        HTTP__NOPE: '1',
        APP__ENVIRONMENT: 'moon',
      });

    expect(attempt).toThrow(ConfigError);
    try {
      attempt();
    } catch (error) {
      const issues = (error as ConfigError).issues;
      expect(issues).toContain('POSTGRES__PORT must be a number');
      expect(issues).toContain('HTTP__RELOAD must be a boolean');
      expect(JSON.stringify(issues)).not.toMatch(/abc|maybe/);
      expect(issues).toContain('HTTP__NOPE does not match any config field');
      expect(issues.some((issue) => issue.startsWith('APP__ENVIRONMENT must be one of'))).toBe(true);
    }
  });

  it('rejects assigning a value to a whole section or to a method', () => {
    expect(() => buildConfig(TestConfig, { POSTGRES: 'x', HTTP__VALIDATE: 'x' })).toThrow(ConfigError);
  });

  it('rejects out of range ports', () => {
    expect(() => buildConfig(TestConfig, { HTTP__SERVE_PORT: '70000' })).toThrow(/SERVE_PORT/);
    expect(() => buildConfig(TestConfig, { POSTGRES__POOL_SIZE: '0' })).toThrow(/POOL_SIZE/);
  });

  it('loads into a plain nested object with arbitrary depth', () => {
    const target = { DEEP: { INNER: { VALUE: 1, FLAG: false, LIST: ['a'] } } };

    loadEnv(target, { DEEP__INNER__VALUE: '42', DEEP__INNER__FLAG: 'yes', DEEP__INNER__LIST: 'x, y' });

    expect(target.DEEP.INNER).toEqual({ VALUE: 42, FLAG: true, LIST: ['x', 'y'] });
  });
});
