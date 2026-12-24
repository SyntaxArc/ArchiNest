import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';
import { ConfigError } from '../config-error.js';

class AppConfig extends BaseConfig {}

const allowedHosts = (env: Record<string, string>): string[] | undefined =>
  AppConfig.load({ env }).EMAIL.ATTACHMENTS.URL_ALLOWED_HOSTS;

describe('EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS', () => {
  it('is unset by default, which allows any host', () => {
    expect(allowedHosts({})).toBeUndefined();
  });

  it('stays unset for an empty variable and allows no host for an empty array', () => {
    expect(allowedHosts({ EMAIL__ATTACHMENTS__URL_ALLOWED_HOSTS: '' })).toBeUndefined();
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
