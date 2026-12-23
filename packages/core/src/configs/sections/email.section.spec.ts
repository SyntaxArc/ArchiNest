import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { ConfigError, buildConfig } from '../env-loader.js';

class AppConfig extends BaseConfig {}

const allowedHosts = (env: Record<string, string>): string[] | undefined =>
  buildConfig(AppConfig, env).EMAIL.ATTACHMENTS.URL_ALLOWED_HOSTS;

describe('EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS', () => {
  it('is unset by default, which allows any host', () => {
    expect(allowedHosts({})).toBeUndefined();
  });

  it('allows no host when the variable is empty or an empty array', () => {
    expect(allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: '' })).toEqual([]);
    expect(allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: '[]' })).toEqual([]);
  });

  it('reads a comma separated list and a JSON array', () => {
    expect(allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: 'a.example, b.example' })).toEqual(['a.example', 'b.example']);
    expect(allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: '["a.example"]' })).toEqual(['a.example']);
  });

  it('rejects an array that cannot be read', () => {
    expect(() => allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: '["a.example"' })).toThrow(ConfigError);
  });
});
