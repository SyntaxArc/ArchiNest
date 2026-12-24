import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BaseConfig } from '../../configs/base.config.js';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { InvalidTokenError } from '../../models/errors/auth.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_SECRET = /^[A-Z2-7]+=*$/;
const INCOMPLETE_BASE32: readonly number[] = [1, 3, 6];

export type TotpReplayGuard = (timeStep: number) => boolean | Promise<boolean>;

export interface TotpCode {
  code: string;
  expiresAt: Date;
}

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

function secretKey(secret: string): Buffer {
  const normalized = secret.replace(/\s+/g, '').toUpperCase();
  if (normalized.replace(/=+$/, '') === '') throw new InvalidArgumentError({ argumentName: 'secret' });
  const length = normalized.replace(/=+$/, '').length;
  const isBase32 = BASE32_SECRET.test(normalized) && !INCOMPLETE_BASE32.includes(length % 8);
  return isBase32 ? base32Decode(normalized) : Buffer.from(secret, 'utf8');
}

export class TotpUtils {
  constructor(private readonly config: AuthConfigSection = BaseConfig.globalConfig().AUTH) {}

  generateSecretKey(): string {
    const { TOTP, PASSWORD_POLICY } = this.config;
    if (TOTP.SECRET_KEY === '') {
      throw new InvalidArgumentError(
        { argumentName: 'AUTH__TOTP__SECRET_KEY' },
        { message: 'AUTH__TOTP__SECRET_KEY is not configured' },
      );
    }
    const digest = createHmac(TOTP.HASH_ALGORITHM, TOTP.SECRET_KEY).update(randomBytes(PASSWORD_POLICY.SALT_LENGTH)).digest();
    return base32Encode(digest);
  }

  private hotp(key: Buffer, counter: number): string {
    const { HASH_ALGORITHM, LENGTH } = this.config.TOTP;
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac(HASH_ALGORITHM, key).update(message).digest();
    const offset = digest.readUInt8(digest.length - 1) & 15;
    const binary = digest.readUInt32BE(offset) & 0x7fffffff;
    return String(binary % 10 ** LENGTH).padStart(LENGTH, '0');
  }

  private timeStep(at: number): number {
    return Math.floor(at / 1000 / this.config.TOTP.TIME_STEP);
  }

  generateTotp(secret: string, at: number = Date.now()): TotpCode {
    const { EXPIRES_IN, TIME_STEP, VERIFICATION_WINDOW } = this.config.TOTP;
    const step = this.timeStep(at);
    const code = this.hotp(secretKey(secret), step);
    const acceptedUntil = (step + VERIFICATION_WINDOW + 1) * TIME_STEP * 1000;
    return { code, expiresAt: new Date(Math.min(at + EXPIRES_IN * 1000, acceptedUntil)) };
  }

  private matchedStep(secret: string, code: string, at: number): number | undefined {
    const key = secretKey(secret);
    if (code === '') throw new InvalidArgumentError({ argumentName: 'code' });
    if (!/^[0-9]+$/.test(code)) throw new InvalidTokenError();
    const { LENGTH, VERIFICATION_WINDOW } = this.config.TOTP;
    if (code.length !== LENGTH) return undefined;
    const current = this.timeStep(at);
    const supplied = Buffer.from(code);
    let matched: number | undefined;
    for (let step = current - VERIFICATION_WINDOW; step <= current + VERIFICATION_WINDOW; step += 1) {
      if (step >= 0 && timingSafeEqual(Buffer.from(this.hotp(key, step)), supplied)) matched = step;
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

  provisioningUri(secret: string, account: string, issuer: string = this.config.TOTP.ISSUER): string {
    const { HASH_ALGORITHM, LENGTH, TIME_STEP } = this.config.TOTP;
    const label = issuer === '' ? encodeURIComponent(account) : `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
    const params = new URLSearchParams({
      secret: base32Encode(secretKey(secret)),
      algorithm: HASH_ALGORITHM,
      digits: String(LENGTH),
      period: String(TIME_STEP),
    });
    if (issuer !== '') params.set('issuer', issuer);
    return `otpauth://totp/${label}?${params.toString()}`;
  }
}
