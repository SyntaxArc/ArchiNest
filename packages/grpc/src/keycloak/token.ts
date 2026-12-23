import type { Metadata } from '@grpc/grpc-js';

const TOKEN_KEYS = ['authorization', 'auth', 'token'] as const;

export function extractGrpcToken(metadata: Metadata): string | undefined {
  for (const key of TOKEN_KEYS) {
    const values = new Set(metadata.get(key).map(String));
    if (values.size === 0) continue;
    const [value = ''] = values;
    if (values.size > 1) return undefined;
    const [scheme = '', ...rest] = value.split(' ');
    const token = scheme.toLowerCase() === 'bearer' ? rest.join(' ').trim() : value;
    return token === '' ? undefined : token;
  }
  return undefined;
}
