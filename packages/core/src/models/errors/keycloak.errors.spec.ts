import { describe, expect, it } from 'vitest';
import {
  InvalidArgumentError,
  RateLimitedError,
  UnauthenticatedError,
  UnavailableError,
} from './errors.js';
import { InvalidPasswordError, InvalidTokenError, TokenExpiredError } from './auth.errors.js';
import { KeycloakRateLimitedError, KeycloakUnavailableError } from './keycloak.errors.js';

describe('Keycloak errors', () => {
  it('maps rate limiting to 429 and unavailability to 503', () => {
    const limited = new KeycloakRateLimitedError();
    const unavailable = new KeycloakUnavailableError({ reason: 'network' });

    expect(limited).toBeInstanceOf(RateLimitedError);
    expect(limited.httpStatus).toBe(429);
    expect(limited.code).toBe('KEYCLOAK_RATE_LIMITED');
    expect(unavailable).toBeInstanceOf(UnavailableError);
    expect(unavailable.httpStatus).toBe(503);
    expect(unavailable.code).toBe('KEYCLOAK_UNAVAILABLE');
  });
});

describe('auth errors', () => {
  it('carries stable codes on the core taxonomy', () => {
    expect(new InvalidTokenError()).toBeInstanceOf(UnauthenticatedError);
    expect(new InvalidTokenError().code).toBe('INVALID_TOKEN');
    expect(new TokenExpiredError().code).toBe('TOKEN_EXPIRED');
    const password = new InvalidPasswordError(['too short']);
    expect(password).toBeInstanceOf(InvalidArgumentError);
    expect(password.details).toEqual({ requirements: ['too short'] });
  });
});
