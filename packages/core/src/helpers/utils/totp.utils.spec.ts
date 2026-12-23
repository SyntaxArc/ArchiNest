import { describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { base32Decode, base32Encode, TotpUtils } from './totp.utils.js';

const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

function utils(overrides: Partial<AuthConfigSection> = {}): TotpUtils {
  return new TotpUtils(Object.assign(new AuthConfigSection(), { TOTP_SECRET_KEY: 'master-key-of-the-spec' }, overrides));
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
    expect(utils({ TOTP_DIGITS: 8 }).generateTotp(RFC_SECRET, seconds * 1000)).toBe(expected);
  });

  it('generates six digit codes by default', () => {
    expect(utils().generateTotp(RFC_SECRET, 59_000)).toBe('287082');
  });

  it('verifies within the window and rejects outside it', () => {
    const totp = utils({ TOTP_WINDOW: 1 });
    const at = 1_700_000_000_000;
    const code = totp.generateTotp(RFC_SECRET, at);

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
    const totp = utils({ TOTP_WINDOW: 0 });
    const at = 1_700_000_000_000;

    expect(totp.verifyTotp(RFC_SECRET, totp.generateTotp(RFC_SECRET, at), at + 30_000)).toBe(false);
  });

  it('generates distinct base32 secrets', () => {
    const totp = utils();
    const secret = totp.generateSecretKey();

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(secret).not.toBe(totp.generateSecretKey());
    expect(totp.verifyTotp(secret, totp.generateTotp(secret))).toBe(true);
  });

  it('builds a provisioning uri', () => {
    const uri = utils({ TOTP_ISSUER: 'ArchiNest' }).provisioningUri('ABC234', 'alice@example.com');

    expect(uri).toBe(
      'otpauth://totp/ArchiNest:alice%40example.com?secret=ABC234&algorithm=SHA1&digits=6&period=30&issuer=ArchiNest',
    );
    expect(utils().provisioningUri('ABC234', 'alice')).toBe(
      'otpauth://totp/alice?secret=ABC234&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('asks for the master key without printing anything secret', () => {
    expect(() => utils({ TOTP_SECRET_KEY: '' }).generateSecretKey()).toThrow(
      new InvalidArgumentError({ argumentName: 'AUTH__TOTP_SECRET_KEY' }, { message: 'AUTH__TOTP_SECRET_KEY is not configured' }),
    );
  });

  it('asks the replay guard about a valid code only and follows its answer', async () => {
    const totp = utils();
    const at = 1_700_000_000_000;
    const code = totp.generateTotp(RFC_SECRET, at - 30_000);
    const guard = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(totp.verifyTotpOnce(RFC_SECRET, '12', guard, at)).resolves.toBe(false);
    expect(guard).not.toHaveBeenCalled();
    await expect(totp.verifyTotpOnce(RFC_SECRET, code, guard, at)).resolves.toBe(true);
    await expect(totp.verifyTotpOnce(RFC_SECRET, code, guard, at)).resolves.toBe(false);
    expect(guard).toHaveBeenCalledWith(Math.floor(at / 30_000) - 1);
  });
});
