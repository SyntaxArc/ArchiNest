import { createPrivateKey, createPublicKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import type { AuthConfigSection } from '../../configs/sections/auth.section.js';
import { JWT_ALGORITHMS } from '../../configs/sections/auth.section.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';

const MIN_KEY_BYTES: Readonly<Record<string, number>> = { HS256: 32, HS384: 48, HS512: 64 };

export interface JwtKey {
  algorithm: string;
  key: Uint8Array | KeyObject;
}

function readPem(text: string, read: (pem: string) => KeyObject): KeyObject {
  try {
    return read(text.replaceAll('\\n', '\n'));
  } catch (error) {
    throw new InvalidArgumentError({ argumentName: 'AUTH__SECRET_KEY' }, { cause: error });
  }
}

export function jwtKey(config: AuthConfigSection, purpose: 'sign' | 'verify'): JwtKey {
  const algorithm = config.JWT.ALGORITHM;
  if (!(JWT_ALGORITHMS as readonly string[]).includes(algorithm)) {
    throw new InvalidArgumentError({ argumentName: 'AUTH__JWT__ALGORITHM' });
  }
  const minimumBytes = MIN_KEY_BYTES[algorithm];
  if (minimumBytes === undefined) {
    return { algorithm, key: readPem(config.SECRET_KEY, purpose === 'sign' ? createPrivateKey : createPublicKey) };
  }
  const key = new TextEncoder().encode(config.SECRET_KEY);
  if (key.length < minimumBytes) throw new InvalidArgumentError({ argumentName: 'AUTH__SECRET_KEY', minimumBytes });
  return { algorithm, key };
}
