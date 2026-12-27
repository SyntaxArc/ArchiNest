import { describe, expect, it } from 'vitest';
import { LanguageType } from '../models/types/language.type.js';
import { BaseConfig } from './base.config.js';
import { ConfigError } from './config-error.js';
import { loadEnv } from './env-loader.js';
import { EnvironmentType } from './environment-type.js';
import { RedisMode } from './sections/index.js';

class TestConfig extends BaseConfig {}

const load = (env: Record<string, string> = {}): TestConfig => TestConfig.load({ env });

function issuesOf(action: () => unknown): readonly string[] {
  try {
    action();
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  return [];
}

describe('BaseConfig.load', () => {
  it('returns the section defaults when the environment is empty', () => {
    const config = load();

    expect(config.POSTGRES.HOST).toBe('localhost');
    expect(config.POSTGRES.PORT).toBe(5432);
    expect(config.HTTP.SERVE_PORT).toBe(3000);
    expect(config.ENVIRONMENT).toBe(EnvironmentType.Local);
    expect(config.LANGUAGE).toBe(LanguageType.Fa);
    expect(config.LOGGING.LEVEL).toBe('info');
    expect(config.KEYCLOAK.REALM_NAME).toBe('master');
    expect(config.AUTH.PASSWORD_POLICY.MIN_LENGTH).toBe(12);
    expect(config.REDIS.MASTER_HOST).toBe('localhost');
    expect(config.REDIS.MODE).toBe(RedisMode.Standalone);
    expect(config.OTEL.IS_ENABLED).toBe(false);
  });

  it('maps top-level names and SECTION__FIELD variables onto the configuration', () => {
    const config = load({
      APP_NAME: 'billing',
      ENVIRONMENT: 'PRODUCTION',
      LANGUAGE: 'EN',
      HTTP__SERVE_PORT: '8080',
      AUTH__JWT__ISSUER: 'issuer',
      POSTGRES__PASSWORD: 's3cret',
    });

    expect(config).toMatchObject({ APP_NAME: 'billing', ENVIRONMENT: 'PRODUCTION', LANGUAGE: 'EN' });
    expect(config.HTTP.SERVE_PORT).toBe(8080);
    expect(config.AUTH.JWT.ISSUER).toBe('issuer');
    expect(config.POSTGRES.PASSWORD).toBe('s3cret');
  });

  it('counts a variable that is set but empty as unset', () => {
    const config = load({ APP_NAME: '', HTTP__SERVE_PORT: '', HTTP__ACCESS_LOG: ' ', REDIS__CLUSTER__NODES: '' });

    expect(config.APP_NAME).toBe('');
    expect(config.HTTP.SERVE_PORT).toBe(3000);
    expect(config.HTTP.ACCESS_LOG).toBe(true);
    expect(config.REDIS.CLUSTER.NODES).toEqual([]);
  });

  it('coerces booleans, lists and optional numbers', () => {
    const config = load({
      HTTP__ACCESS_LOG: 'off',
      LOGGING__JSON: '1',
      HTTP__FORWARDED_ALLOW_IPS: '["10.0.0.1","10.0.0.2"]',
      REDIS__CLUSTER__NODES: 'a:7000, b:7001',
      HTTP__MAX_BODY_SIZE: '1024',
    });

    expect(config.HTTP.ACCESS_LOG).toBe(false);
    expect(config.LOGGING.JSON).toBe(true);
    expect(config.HTTP.FORWARDED_ALLOW_IPS).toEqual(['10.0.0.1', '10.0.0.2']);
    expect(config.REDIS.CLUSTER.NODES).toEqual(['a:7000', 'b:7001']);
    expect(config.HTTP.MAX_BODY_SIZE).toBe(1024);
    expect(load().HTTP.MAX_BODY_SIZE).toBeUndefined();
  });

  it('reads a record as JSON or as key=value pairs', () => {
    expect(load({ OTEL__OTLP_HEADERS: 'x-team=core, x-env=prod' }).OTEL.OTLP_HEADERS).toEqual({ 'x-team': 'core', 'x-env': 'prod' });
    expect(load({ OTEL__OTLP_HEADERS: '{"x-team":"core"}' }).OTEL.OTLP_HEADERS).toEqual({ 'x-team': 'core' });
    expect(issuesOf(() => load({ OTEL__OTLP_HEADERS: 'broken' }))).toEqual([
      'OTEL__OTLP_HEADERS must be a JSON object or a list of key=value pairs',
    ]);
  });

  it('accepts a whole section as JSON and lets a single field win over it', () => {
    const config = load({ REDIS: '{"MASTER_HOST":"cache","PORT":6380}', REDIS__PORT: '6381' });

    expect(config.REDIS.MASTER_HOST).toBe('cache');
    expect(config.REDIS.PORT).toBe(6381);
  });

  it('ignores variables that do not belong to the configuration', () => {
    expect(load({ PATH: '/usr/bin', UNKNOWN__THING: 'x', __WEIRD: 'y', HTTP__: 'z' }).HTTP.SERVE_PORT).toBe(3000);
  });

  it('does not share state between two loads', () => {
    load({ POSTGRES__HOST: 'first' });

    expect(load().POSTGRES.HOST).toBe('localhost');
  });
});

describe('customize and APP_NAME', () => {
  it('copies the application settings into the sections that need them', () => {
    const config = load({ APP_NAME: 'orders', ENVIRONMENT: 'BETA' });

    expect(config.OTEL).toMatchObject({ SERVICE_NAME: 'orders', ENVIRONMENT: 'BETA' });
    expect(config.HTTP.PROJECT_NAME).toBe('orders');
    expect(config.AUTH.JWT.ISSUER).toBe('orders');
    expect(config.TEMPORAL.CLIENT_IDENTITY).toBe('orders');
  });

  it('keeps explicit values', () => {
    const config = load({ APP_NAME: 'orders', OTEL__SERVICE_NAME: 'orders-api', AUTH__JWT__ISSUER: 'sso', HTTP__PROJECT_NAME: 'Orders' });

    expect(config.OTEL.SERVICE_NAME).toBe('orders-api');
    expect(config.AUTH.JWT.ISSUER).toBe('sso');
    expect(config.HTTP.PROJECT_NAME).toBe('Orders');
  });

  it('runs customize after the environment and before the copies', () => {
    class CustomConfig extends BaseConfig {
      override customize(): void {
        this.APP_NAME = `${this.POSTGRES.DATABASE}-service`;
        this.HTTP.ACCESS_LOG = this.ENVIRONMENT !== EnvironmentType.Production;
      }
    }

    const config = CustomConfig.load({ env: { POSTGRES__DATABASE: 'orders', ENVIRONMENT: 'PRODUCTION' } });

    expect(config.HTTP.ACCESS_LOG).toBe(false);
    expect(config.OTEL.SERVICE_NAME).toBe('orders-service');
  });
});

describe('validation', () => {
  it('reports every problem in a single ConfigError without printing values', () => {
    const issues = issuesOf(() =>
      load({ POSTGRES__PORT: 'abc', HTTP__ACCESS_LOG: 'maybe', HTTP__NOPE: '1', ENVIRONMENT: 'moon', LANGUAGE: 'xx' }),
    );

    expect(issues).toContain('POSTGRES__PORT must be a number');
    expect(issues).toContain('HTTP__ACCESS_LOG must be a boolean');
    expect(issues).toContain('HTTP__NOPE does not match any config field');
    expect(issues).toContain('ENVIRONMENT must be one of PRODUCTION, STAGING, BETA, ALPHA, TEST, DEV, LOCAL');
    expect(issues).toContain('LANGUAGE must be one of FA, EN');
    expect(JSON.stringify(issues)).not.toMatch(/abc|maybe|moon/);
  });

  it('rejects a method, a section without JSON and values out of range', () => {
    expect(() => load({ HTTP__VALIDATE: 'x' })).toThrow(ConfigError);
    expect(() => load({ HTTP__validate: 'x' })).toThrow(ConfigError);
    expect(() => load({ HTTP__SERVE_PORT: '70000' })).toThrow(/SERVE_PORT/);
    expect(() => load({ POSTGRES__POOL__SIZE: '0' })).toThrow(/POOL__SIZE/);
  });

  it('loads into a plain nested object with arbitrary depth', () => {
    const target = { DEEP: { INNER: { VALUE: 1, FLAG: false, LIST: ['a'] } } };

    loadEnv(target, { DEEP__INNER__VALUE: '42', DEEP__INNER__FLAG: 'yes', DEEP__INNER__LIST: 'x, y' });

    expect(target.DEEP.INNER).toEqual({ VALUE: 42, FLAG: true, LIST: ['x', 'y'] });
  });
});

describe('standard OTEL_* variables', () => {
  const standard = { OTEL__USE_STANDARD_ENV: 'true' };

  it('applies them at load only when OTEL__USE_STANDARD_ENV is on', () => {
    const env = { OTEL_SERVICE_NAME: 'std', OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf' };

    expect(load(env).OTEL).toMatchObject({ SERVICE_NAME: '', PROTOCOL: 'grpc' });
    expect(load({ ...env, ...standard }).OTEL).toMatchObject({ SERVICE_NAME: 'std', PROTOCOL: 'http/protobuf' });
  });

  it('keeps an explicit value that equals the default', () => {
    const config = load({ ...standard, OTEL__PROTOCOL: 'grpc', OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf' });

    expect(config.OTEL.PROTOCOL).toBe('grpc');
  });

  it('keeps a value assigned by a whole section given as JSON', () => {
    const config = load({ OTEL: '{"USE_STANDARD_ENV":true,"TIMEOUT":10}', OTEL_EXPORTER_OTLP_TIMEOUT: '2000' });

    expect(config.OTEL.TIMEOUT).toBe(10);
  });

  it('keeps an explicit empty set of signal headers', () => {
    const config = load({ ...standard, OTEL__TRACES_HEADERS: '{}', OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'a=1' });

    expect(config.OTEL.TRACES_HEADERS).toEqual({});
  });

  it('prefers OTEL__SERVICE_NAME, then OTEL_SERVICE_NAME, then APP_NAME', () => {
    const env = { APP_NAME: 'app', OTEL_SERVICE_NAME: 'std' };

    expect(load(env).OTEL.SERVICE_NAME).toBe('app');
    expect(load({ ...env, ...standard }).OTEL.SERVICE_NAME).toBe('std');
    expect(load({ ...env, ...standard, OTEL__SERVICE_NAME: 'own' }).OTEL.SERVICE_NAME).toBe('own');
  });

  it('shrinks an untouched batch size and leaves an assigned one to validation', () => {
    expect(load({ OTEL__SPAN_BATCH_MAX_QUEUE_SIZE: '100' }).OTEL.SPAN_BATCH_MAX_EXPORT_BATCH_SIZE).toBe(100);
    expect(
      issuesOf(() => load({ OTEL__SPAN_BATCH_MAX_QUEUE_SIZE: '100', OTEL__SPAN_BATCH_MAX_EXPORT_BATCH_SIZE: '512' })),
    ).toEqual(['OTEL__SPAN_BATCH_MAX_EXPORT_BATCH_SIZE must not exceed OTEL__SPAN_BATCH_MAX_QUEUE_SIZE']);
  });
});
