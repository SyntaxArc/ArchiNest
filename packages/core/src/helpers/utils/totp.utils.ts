import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SALT_BYTES = 16;

export type TotpReplayGuard = (timeStep: number) => boolean | Promise<boolean>;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text: string): Buffer {
  const cleaned = text.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of cleaned) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index === -1) throw new TypeError('invalid base32 secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export class TotpUtils {
  constructor(private readonly config: AuthConfigSection) {}

  generateSecretKey(): string {
    const masterKey = this.config.TOTP_SECRET_KEY;
    if (masterKey === '') {
      throw new InvalidArgumentError(
        { argumentName: 'AUTH__TOTP_SECRET_KEY' },
        { message: 'AUTH__TOTP_SECRET_KEY is not configured' },
      );
    }
    return base32Encode(createHmac('sha1', masterKey).update(randomBytes(SALT_BYTES)).digest());
  }

  private hotp(secret: string, counter: number): string {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const key = base32Decode(secret);
    if (key.length === 0) throw new InvalidArgumentError({ argumentName: 'secret' });
    const digest = createHmac('sha1', key).update(message).digest();
    const offset = (digest[digest.length - 1] as number) & 15;
    const binary =
      (((digest[offset] as number) & 127) << 24) |
      (((digest[offset + 1] as number) & 255) << 16) |
      (((digest[offset + 2] as number) & 255) << 8) |
      ((digest[offset + 3] as number) & 255);
    return String(binary % 10 ** this.config.TOTP_DIGITS).padStart(this.config.TOTP_DIGITS, '0');
  }

  generateTotp(secret: string, at: number = Date.now()): string {
    return this.hotp(secret, Math.floor(at / 1000 / this.config.TOTP_PERIOD_SECONDS));
  }

  private matchedStep(secret: string, code: string, at: number): number | undefined {
    const counter = Math.floor(at / 1000 / this.config.TOTP_PERIOD_SECONDS);
    const supplied = Buffer.from(code);
    let matched: number | undefined;
    for (let step = -this.config.TOTP_WINDOW; step <= this.config.TOTP_WINDOW; step += 1) {
      const candidate = Buffer.from(this.hotp(secret, counter + step));
      if (candidate.length === supplied.length && timingSafeEqual(candidate, supplied)) matched = counter + step;
    }
    return matched;
  }

  verifyTotp(secret: string, code: string, at: number = Date.now()): boolean {
    return this.matchedStep(secret, code, at) !== undefined;
  }

  async verifyTotpOnce(secret: string, code: string, replayGuard: TotpReplayGuard, at: number = Date.now()): Promise<boolean> {
    const step = this.matchedStep(secret, code, at);
    if (step === undefined) return false;
    return (await replayGuard(step)) === true;
  }

  provisioningUri(secret: string, account: string, issuer: string = this.config.TOTP_ISSUER): string {
    const label = issuer === '' ? encodeURIComponent(account) : `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
    const params = new URLSearchParams({
      secret,
      algorithm: 'SHA1',
      digits: String(this.config.TOTP_DIGITS),
      period: String(this.config.TOTP_PERIOD_SECONDS),
    });
    if (issuer !== '') params.set('issuer', issuer);
    return `otpauth://totp/${label}?${params.toString()}`;
  }
}
