import { DatabaseQueryError, NotFoundError, UnavailableError } from '@archinest/core';
import { status } from '@grpc/grpc-js';
import { describe, expect, it } from 'vitest';
import { encodeAdditionalData, grpcStatusCode, toGrpcStatusError } from './status-error.js';

describe('gRPC error mapping', () => {
  it('keeps unknown status numbers internal', () => {
    expect(grpcStatusCode(5)).toBe(status.NOT_FOUND);
    expect(grpcStatusCode(99)).toBe(status.INTERNAL);
  });

  it('sends the details of client errors only', () => {
    expect(toGrpcStatusError(new NotFoundError({ id: 1 })).metadata?.get('additional_data')).toEqual(['{"id":1}']);
    const failure = toGrpcStatusError(new DatabaseQueryError({ sql: 'select secret' }, { message: 'select secret' }));
    expect(failure.metadata).toBeUndefined();
    expect(failure.message).not.toContain('secret');
  });

  it('sends the details of server errors that are not internal', () => {
    const failure = toGrpcStatusError(new UnavailableError({ service: 'billing' }));
    expect(failure.metadata?.get('additional_data')).toEqual(['{"service":"billing"}']);
  });

  it('marks data that cannot be serialised or is too large', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(encodeAdditionalData(cyclic)).toBe('{"truncated":true}');
    expect(encodeAdditionalData({ text: 'ک'.repeat(1000) })).toBe('{"truncated":true}');
  });
});
