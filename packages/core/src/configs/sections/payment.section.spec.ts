import { describe, expect, it } from 'vitest';
import { BaseConfig } from '../base.config.js';

describe('payment gateway sections', () => {
  it('reads the SOCKS proxies from the environment', () => {
    const config = BaseConfig.load({
      env: { PARSIAN_SHAPARAK__PROXIES__socks5: 'socks5://a:1', SAMAN_SHAPARAK__PROXIES__socks5h: 'socks5h://b:2' },
    });

    expect(config.PARSIAN_SHAPARAK.PROXIES.socks5).toBe('socks5://a:1');
    expect(config.SAMAN_SHAPARAK.PROXIES.socks5h).toBe('socks5h://b:2');
  });
});
