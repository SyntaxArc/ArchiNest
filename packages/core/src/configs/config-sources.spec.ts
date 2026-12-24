import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseConfig } from './base.config.js';
import type { ConfigSources } from './config-sources.js';

let directory: string;

const file = (name: string, content: string): string => {
  const path = join(directory, name);
  writeFileSync(path, content);
  return path;
};

const nameFrom = (sources: ConfigSources): string => BaseConfig.load(sources).APP_NAME;

describe('configuration sources', () => {
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'archinest-config-'));
    vi.spyOn(process, 'cwd').mockReturnValue(directory);
    vi.stubEnv('APP_NAME', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it('reads .env of the working directory, and the environment wins over it', () => {
    file('.env', 'APP_NAME=from-file\nHTTP__SERVE_PORT=8080\n');

    expect(BaseConfig.load()).toMatchObject({ APP_NAME: 'from-file' });
    expect(BaseConfig.load().HTTP.SERVE_PORT).toBe(8080);

    vi.stubEnv('APP_NAME', 'from-environment');
    expect(nameFrom({})).toBe('from-environment');
  });

  it('expands references to other variables in .env', () => {
    file('.env', 'STAGE=beta\nAPP_NAME=orders-${STAGE}\nREDIS__MASTER_HOST=${CACHE:-localhost}\n');

    expect(BaseConfig.load().APP_NAME).toBe('orders-beta');
    expect(BaseConfig.load().REDIS.MASTER_HOST).toBe('localhost');
  });

  it('takes a variable that refers to itself from the environment', () => {
    vi.stubEnv('APP_NAME', undefined);
    vi.stubEnv('REGION', 'eu');
    file('.env', 'REGION=${REGION}-west\nAPP_NAME=orders-${REGION}\n');

    expect(BaseConfig.load().APP_NAME).toBe('orders-eu-west');
  });

  it('lets a later env file win and skips a missing one', () => {
    const first = file('.env.shared', 'APP_NAME=shared\nHTTP__SERVE_PORT=8080\n');
    const second = file('.env.local', 'APP_NAME=local\n');
    const config = BaseConfig.load({ envFile: [first, second, join(directory, 'missing')] });

    expect(config.APP_NAME).toBe('local');
    expect(config.HTTP.SERVE_PORT).toBe(8080);
  });

  it('puts a settings file above the environment, package.json above that and secret files on top', () => {
    vi.stubEnv('APP_NAME', 'environment');
    const settingsFile = file('settings.json', '{"APP_NAME":"settings","HTTP":{"CORS":{"ALLOW_ORIGINS":["https://a.example"]}}}');
    expect(BaseConfig.load({ settingsFile })).toMatchObject({ APP_NAME: 'settings' });
    expect(BaseConfig.load({ settingsFile }).HTTP.CORS.ALLOW_ORIGINS).toEqual(['https://a.example']);

    file('package.json', '{"name":"orders","archinest":{"APP_NAME":"package"}}');
    expect(nameFrom({ settingsFile })).toBe('package');

    const secretsDir = join(directory, 'secrets');
    mkdirSync(secretsDir);
    writeFileSync(join(secretsDir, 'APP_NAME'), 'secret\n');
    writeFileSync(join(secretsDir, 'POSTGRES__PASSWORD'), 's3cret\n');
    expect(nameFrom({ settingsFile, secretsDir })).toBe('secret');
    expect(BaseConfig.load({ secretsDir }).POSTGRES.PASSWORD).toBe('s3cret');
  });

  it('is isolated from the machine when the environment is passed in', () => {
    file('.env', 'APP_NAME=from-file\n');
    file('package.json', '{"archinest":{"APP_NAME":"package"}}');
    vi.stubEnv('APP_NAME', 'environment');

    expect(nameFrom({ env: {} })).toBe('');
  });

  it('ignores the locale that some shells keep in LANGUAGE', () => {
    vi.stubEnv('LANGUAGE', 'en_US:en');

    expect(BaseConfig.load().LANGUAGE).toBe('FA');
  });

  it('takes the sources a class declares', () => {
    const envFile = file('.env.orders', 'APP_NAME=orders\n');
    class OrdersConfig extends BaseConfig {
      static override readonly sources: ConfigSources = { envFile };
    }

    expect(OrdersConfig.load().APP_NAME).toBe('orders');
    expect(OrdersConfig.load({ env: { APP_NAME: 'test' }, envFile: false }).APP_NAME).toBe('test');
  });

  it('refuses a settings file that is not a JSON object', () => {
    expect(() => BaseConfig.load({ settingsFile: file('settings.json', '[1]') })).toThrow(/must hold a JSON object/);
  });
});
