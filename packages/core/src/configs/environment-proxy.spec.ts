import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environmentProxy } from './environment-proxy.js';

const VARIABLES = ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'].flatMap((name) => [name, name.toUpperCase()]);
const TARGET = new URL('https://api.example.com:8443/path');

beforeEach(() => VARIABLES.forEach((name) => vi.stubEnv(name, '')));
afterEach(() => vi.unstubAllEnvs());

describe('environmentProxy', () => {
  it('is undefined when no variable is set', () => {
    expect(environmentProxy(TARGET)).toBeUndefined();
  });

  it('picks the variable of the scheme, lower case first', () => {
    vi.stubEnv('HTTP_PROXY', 'http://plain:1');
    vi.stubEnv('HTTPS_PROXY', 'http://upper:2');
    expect(environmentProxy(TARGET)).toBe('http://upper:2');
    expect(environmentProxy(new URL('http://api.example.com'))).toBe('http://plain:1');

    vi.stubEnv('https_proxy', 'http://lower:3');
    expect(environmentProxy(TARGET)).toBe('http://lower:3');
  });

  it('falls back to all_proxy and adds a missing scheme', () => {
    vi.stubEnv('ALL_PROXY', 'proxy:3128');
    expect(environmentProxy(TARGET)).toBe('http://proxy:3128');
  });

  it('returns a SOCKS proxy only to a caller that supports it', () => {
    vi.stubEnv('all_proxy', 'socks5h://proxy:1080');
    expect(environmentProxy(TARGET)).toBeUndefined();
    expect(environmentProxy(TARGET, { socks: true })).toBe('socks5h://proxy:1080');
  });

  it.each(['*', 'example.com', '.example.com', '*.example.com', 'API.example.com', 'api.example.com:8443', 'other.test, example.com'])(
    'skips the proxy for no_proxy %s',
    (value) => {
      vi.stubEnv('https_proxy', 'http://proxy:3128');
      vi.stubEnv('no_proxy', value);
      expect(environmentProxy(TARGET)).toBeUndefined();
    },
  );

  it.each(['ample.com', 'api.example.com:443', ' , '])('keeps the proxy for no_proxy %s', (value) => {
    vi.stubEnv('https_proxy', 'http://proxy:3128');
    vi.stubEnv('no_proxy', value);
    expect(environmentProxy(TARGET)).toBe('http://proxy:3128');
  });
});
