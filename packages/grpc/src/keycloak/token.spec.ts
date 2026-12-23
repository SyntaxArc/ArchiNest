import { Metadata } from '@grpc/grpc-js';
import { describe, expect, it } from 'vitest';
import { extractGrpcToken } from './token.js';

function metadataWith(...entries: [string, string][]): Metadata {
  const metadata = new Metadata();
  for (const [key, value] of entries) metadata.add(key, value);
  return metadata;
}

describe('extractGrpcToken', () => {
  it.each([
    ['authorization', 'Bearer abc', 'abc'],
    ['auth', 'bearer abc', 'abc'],
    ['token', 'abc', 'abc'],
  ])('reads the %s entry', (key, value, token) => {
    expect(extractGrpcToken(metadataWith([key, value]))).toBe(token);
  });

  it('refuses a repeated header with different values', () => {
    expect(extractGrpcToken(metadataWith(['authorization', 'Bearer a'], ['authorization', 'Bearer b']))).toBeUndefined();
  });

  it('finds nothing without a token', () => {
    expect(extractGrpcToken(metadataWith(['authorization', 'Bearer ']))).toBeUndefined();
    expect(extractGrpcToken(new Metadata())).toBeUndefined();
  });
});
