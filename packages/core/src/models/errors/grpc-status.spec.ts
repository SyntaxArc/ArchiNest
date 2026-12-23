import { describe, expect, it } from 'vitest';
import { InvalidCredentialsError, TokenExpiredError } from './auth.errors.js';
import { NotFoundError } from './resource.errors.js';
import { InternalError, UnavailableError } from './system.errors.js';
import { InvalidPhoneNumberError, OutOfRangeError } from './validation.errors.js';

describe('gRPC status of errors', () => {
  it.each([
    [InvalidPhoneNumberError, 3],
    [NotFoundError, 5],
    [OutOfRangeError, 11],
    [InternalError, 13],
    [UnavailableError, 14],
    [TokenExpiredError, 16],
    [InvalidCredentialsError, 16],
  ])('gives %o the status %i', (ErrorClass, status) => {
    expect(new ErrorClass().grpcStatus).toBe(status);
  });
});
