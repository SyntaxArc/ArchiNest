import { describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import type { TotpConfigSection } from '../../configs/sections/auth.section.js';
import { InvalidTokenError } from '../../models/errors/auth.errors.js';
import { base32Decode, base32Encode, TotpUtils } from './totp.utils.js';

const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

function utils(overrides: Partial<TotpConfigSection> = {}): TotpUtils {
  const config = new AuthConfigSection();
  Object.assign(config.TOTP, { SECRET_KEY: 'master-key-of-the-spec' }, overrides);
  return new TotpUtils(config);
}

describe('base32', () => {
  it('round-trips bytes and matches RFC 4648 vectors', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    expect(base32Decode('mzxw 6ytb oi===').toString()).toBe('foobar');
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
  });

  it('rejects invalid input', () => {
    expect(() => base32Decode('abc1')).toThrow(TypeError);
  });
});

describe('TotpUtils', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('matches the RFC 6238 vector at %i', (seconds, expected) => {
    expect(utils({ LENGTH: 8 }).generateTotp(RFC_SECRET, seconds * 1000).code).toBe(expected);
  });

  it('generates six digit codes by default', () => {
    expect(utils().generateTotp(RFC_SECRET, 59_000).code).toBe('287082');
  });

  it('verifies within the window and rejects outside it', () => {
    const totp = utils({ VERIFICATION_WINDOW: 1 });
    const at = 1_700_000_000_000;
    const { code } = totp.generateTotp(RFC_SECRET, at);

    expect(totp.verifyTotp(RFC_SECRET, code, at)).toBe(true);
    expect(totp.verifyTotp(RFC_SECRET, code, at + 30_000)).toBe(true);
    expect(totp.verifyTotp(RFC_SECRET, code, at - 30_000)).toBe(true);
    expect(totp.verifyTotp(RFC_SECRET, code, at + 95_000)).toBe(false);
    expect(totp.verifyTotp(RFC_SECRET, '000000'.replace(/./g, code[0] === '0' ? '1' : '0'), at)).toBe(false);
    expect(totp.verifyTotp(RFC_SECRET, '12', at)).toBe(false);
  });

  it.each(['', ' ', '===='])('refuses the empty secret %j instead of using a predictable key', (secret) => {
    const totp = utils();
    expect(() => totp.generateTotp(secret)).toThrow(InvalidArgumentError);
    expect(() => totp.verifyTotp(secret, '287082', 59_000)).toThrow(InvalidArgumentError);
  });

  it('is strict with a zero window', () => {
    const totp = utils({ VERIFICATION_WINDOW: 0 });
    const at = 1_700_000_000_000;

    expect(totp.verifyTotp(RFC_SECRET, totp.generateTotp(RFC_SECRET, at).code, at + 30_000)).toBe(false);
  });

  it('generates distinct base32 secrets', () => {
    const totp = utils();
    const secret = totp.generateSecretKey();

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(secret).not.toBe(totp.generateSecretKey());
    expect(totp.verifyTotp(secret, totp.generateTotp(secret).code)).toBe(true);
  });

  it('builds a provisioning uri', () => {
    const uri = utils({ ISSUER: 'ArchiNest' }).provisioningUri('ABCD2345', 'alice@example.com');

    expect(uri).toBe(
      'otpauth://totp/ArchiNest:alice%40example.com?secret=ABCD2345&algorithm=SHA1&digits=6&period=30&issuer=ArchiNest',
    );
    expect(utils().provisioningUri('ABCD2345', 'alice')).toBe(
      'otpauth://totp/alice?secret=ABCD2345&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('uses the raw bytes of a secret that is not base32, as ArchiPy does', () => {
    const totp = utils();
    const uuid = '0b6f4a4e-1a0f-4c6e-9a57-0d1f6a2f9b10';
    const { code } = totp.generateTotp(uuid, 59_000);

    expect(code).toBe(totp.generateTotp(base32Encode(Buffer.from(uuid)), 59_000).code);
    expect(totp.verifyTotp(uuid, code, 59_000)).toBe(true);
    expect(totp.provisioningUri(uuid, 'alice')).toContain(`secret=${base32Encode(Buffer.from(uuid))}&`);
  });

  it('reports when the code expires, never later than it is accepted', () => {
    const at = 1_700_000_010_000;

    expect(utils({ EXPIRES_IN: 20 }).generateTotp(RFC_SECRET, at).expiresAt).toEqual(new Date(at + 20_000));
    const { code, expiresAt } = utils().generateTotp(RFC_SECRET, at);
    expect(utils().verifyTotp(RFC_SECRET, code, expiresAt.getTime() - 1)).toBe(true);
    expect(utils().verifyTotp(RFC_SECRET, code, expiresAt.getTime())).toBe(false);
  });

  it('uses the configured hash algorithm', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890123456789012'));

    expect(utils({ LENGTH: 8, HASH_ALGORITHM: 'SHA256' }).generateTotp(secret, 59_000).code).toBe('46119246');
  });

  it('rejects an empty code and one that is not a number', () => {
    expect(() => utils().verifyTotp(RFC_SECRET, '')).toThrow(InvalidArgumentError);
    expect(() => utils().verifyTotp(RFC_SECRET, '12a456')).toThrow(InvalidTokenError);
  });

  it('asks for the master key without printing anything secret', () => {
    expect(() => utils({ SECRET_KEY: '' }).generateSecretKey()).toThrow(
      new InvalidArgumentError({ argumentName: 'AUTH__TOTP__SECRET_KEY' }, { message: 'AUTH__TOTP__SECRET_KEY is not configured' }),
    );
  });

  it('asks the replay guard about a valid code only and follows its answer', async () => {
    const totp = utils();
    const at = 1_700_000_000_000;
    const { code } = totp.generateTotp(RFC_SECRET, at - 30_000);
    const guard = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(totp.verifyTotpOnce(RFC_SECRET, '12', guard, at)).resolves.toBe(false);
    expect(guard).not.toHaveBeenCalled();
    await expect(totp.verifyTotpOnce(RFC_SECRET, code, guard, at)).resolves.toBe(true);
    await expect(totp.verifyTotpOnce(RFC_SECRET, code, guard, at)).resolves.toBe(false);
    expect(guard).toHaveBeenCalledWith(Math.floor(at / 30_000) - 1);
  });
});
