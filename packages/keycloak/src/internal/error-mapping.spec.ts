import { describe, expect, it } from 'vitest';
import {
  AlreadyExistsError,
  BaseError,
  ConflictError,
  InternalError,
  InvalidArgumentError,
  ClientAlreadyExistsError,
  KeycloakConnectionTimeoutError,
  PasswordPolicyError,
  RealmAlreadyExistsError,
  RoleAlreadyExistsError,
  UserAlreadyExistsError,
  KeycloakBadRequestError,
  KeycloakConflictError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakRateLimitedError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakUnavailableError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitExceededError,
  UnauthenticatedError,
  UnavailableError,
  toErrorBody,
} from '@archinest/core';
import { KeycloakHttpFailure, KeycloakNetworkFailure, mapKeycloakFailure } from './error-mapping.js';
import type { KeycloakFailure } from './error-mapping.js';

function failure(overrides: Partial<KeycloakFailure>): KeycloakHttpFailure {
  return new KeycloakHttpFailure({ status: 500, body: undefined, kind: 'admin', method: 'GET', path: '/x', ...overrides });
}

describe('mapKeycloakFailure', () => {
  it.each([
    [{ status: 400, kind: 'admin' as const }, KeycloakBadRequestError, InvalidArgumentError, 'KEYCLOAK_BAD_REQUEST'],
    [{ status: 401, kind: 'other' as const }, KeycloakInvalidTokenError, UnauthenticatedError, 'KEYCLOAK_INVALID_TOKEN'],
    [{ status: 403 }, KeycloakInsufficientPermissionsError, PermissionDeniedError, 'KEYCLOAK_INSUFFICIENT_PERMISSIONS'],
    [{ status: 404 }, KeycloakResourceNotFoundError, NotFoundError, 'KEYCLOAK_RESOURCE_NOT_FOUND'],
    [{ status: 409 }, KeycloakConflictError, ConflictError, 'KEYCLOAK_CONFLICT'],
    [{ status: 409, creating: true }, KeycloakResourceExistsError, AlreadyExistsError, 'KEYCLOAK_RESOURCE_EXISTS'],
    [{ status: 429 }, KeycloakRateLimitedError, RateLimitExceededError, 'KEYCLOAK_RATE_LIMITED'],
    [{ status: 502 }, KeycloakUnavailableError, UnavailableError, 'KEYCLOAK_UNAVAILABLE'],
    [{ status: 503 }, KeycloakUnavailableError, UnavailableError, 'KEYCLOAK_UNAVAILABLE'],
    [{ status: 504 }, KeycloakUnavailableError, UnavailableError, 'KEYCLOAK_UNAVAILABLE'],
    [{ status: 500 }, KeycloakInternalError, InternalError, 'KEYCLOAK_ERROR'],
    [{ status: 418 }, KeycloakBadRequestError, InvalidArgumentError, 'KEYCLOAK_BAD_REQUEST'],
  ])('maps %o', (input, Specific, Base, code) => {
    const source = failure(input);
    const mapped = mapKeycloakFailure(source);

    expect(mapped).toBeInstanceOf(Specific);
    expect(mapped).toBeInstanceOf(Base);
    expect(mapped).toBeInstanceOf(BaseError);
    expect(mapped.code).toBe(code);
    expect(mapped.cause).toBe(source);
  });

  it.each([
    ['/admin/realms/r/users', UserAlreadyExistsError, 'USER_ALREADY_EXISTS'],
    ['/admin/realms/r/clients', ClientAlreadyExistsError, 'CLIENT_ALREADY_EXISTS'],
    ['/admin/realms/r/roles', RoleAlreadyExistsError, 'ROLE_ALREADY_EXISTS'],
    ['/admin/realms/r/clients/c1/roles', RoleAlreadyExistsError, 'ROLE_ALREADY_EXISTS'],
    ['/admin/realms', RealmAlreadyExistsError, 'REALM_ALREADY_EXISTS'],
    ['/admin/realms/r/groups', KeycloakResourceExistsError, 'KEYCLOAK_RESOURCE_EXISTS'],
    ['/admin/realms/r/clients/c1/protocol-mappers/models', KeycloakResourceExistsError, 'KEYCLOAK_RESOURCE_EXISTS'],
  ])('names what exists already at %s', (path, Specific, code) => {
    const mapped = mapKeycloakFailure(failure({ status: 409, method: 'POST', path, creating: true }));

    expect(mapped).toBeInstanceOf(Specific);
    expect(mapped).toBeInstanceOf(KeycloakResourceExistsError);
    expect(mapped.code).toBe(code);
  });

  it('reports a conflicting update as a conflict', () => {
    const body = { errorMessage: 'Conflict detected' };

    const mapped = mapKeycloakFailure(failure({ status: 409, method: 'PUT', path: '/admin/realms/r/users/u1', body }));

    expect(mapped).toBeInstanceOf(KeycloakConflictError);
  });

  it('knows a duplicate user by the message', () => {
    const body = { errorMessage: 'User exists with same email' };

    expect(mapKeycloakFailure(failure({ status: 409, method: 'POST', body }))).toBeInstanceOf(UserAlreadyExistsError);
  });

  it('reports a refused password as a policy violation', () => {
    const body = { error: 'invalidPasswordMinLengthMessage', error_description: 'Invalid password: minimum length 8.' };

    const mapped = mapKeycloakFailure(failure({ status: 400, method: 'PUT', body }));

    expect(mapped).toBeInstanceOf(PasswordPolicyError);
    expect(mapped).toBeInstanceOf(KeycloakBadRequestError);
  });

  it('exposes the Keycloak message only for client errors', () => {
    const client = mapKeycloakFailure(failure({ status: 400, body: { errorMessage: 'Password policy not met' } }));
    const server = mapKeycloakFailure(failure({ status: 500, body: { errorMessage: 'stack trace here' } }));

    expect(client.message).toBe('Password policy not met');
    expect(client.details).toEqual({ status: 400, reason: 'Password policy not met' });
    expect(server.details).toEqual({ status: 500 });
    expect(toErrorBody(server).message).toBe('Internal server error');
  });

  it('maps token endpoint failures by their OAuth error', () => {
    const grant = mapKeycloakFailure(
      failure({ status: 400, kind: 'token', body: { error: 'invalid_grant', error_description: 'Invalid user credentials' } }),
    );
    const client = mapKeycloakFailure(
      failure({ status: 401, kind: 'token', body: { error: 'invalid_client', error_description: 'Invalid client secret' } }),
    );
    const request = mapKeycloakFailure(
      failure({ status: 400, kind: 'token', body: { error: 'invalid_request', error_description: 'Missing parameter' } }),
    );
    const scope = mapKeycloakFailure(failure({ status: 400, kind: 'token', body: { error: 'invalid_scope' } }));
    const audience = mapKeycloakFailure(
      failure({ status: 400, kind: 'token', body: { error: 'invalid_client', error_description: 'Audience not found' } }),
    );

    expect(grant).toBeInstanceOf(KeycloakInvalidCredentialsError);
    expect(grant.message).toBe('Invalid credentials');
    expect(client).toBeInstanceOf(KeycloakInternalError);
    expect(client.httpStatus).toBe(500);
    expect(request).toBeInstanceOf(KeycloakBadRequestError);
    expect(request.message).toBe('Missing parameter');
    expect(scope).toBeInstanceOf(KeycloakBadRequestError);
    expect(audience).toBeInstanceOf(KeycloakBadRequestError);
  });

  it('treats a rejected userinfo call as an invalid token', () => {
    expect(mapKeycloakFailure(failure({ status: 401, kind: 'userinfo' }))).toBeInstanceOf(KeycloakInvalidTokenError);
  });

  it('treats rejected admin credentials as an internal failure', () => {
    const mapped = mapKeycloakFailure(failure({ status: 401, kind: 'admin' }));

    expect(mapped).toBeInstanceOf(KeycloakInternalError);
    expect(mapped.details).toEqual({ status: 401, reason: 'admin credentials rejected' });
  });

  it('maps network failures and timeouts to unavailable with the cause kept', () => {
    const cause = new Error('ECONNREFUSED');
    const network = new KeycloakNetworkFailure('GET', '/x', false, cause);
    const timeout = new KeycloakNetworkFailure('GET', '/x', true, cause);

    const mappedNetwork = mapKeycloakFailure(network);
    const mappedTimeout = mapKeycloakFailure(timeout);

    expect(mappedNetwork).toBeInstanceOf(KeycloakUnavailableError);
    expect(mappedNetwork.details).toEqual({ reason: 'network' });
    expect(mappedNetwork.cause).toBe(network);
    expect(network.cause).toBe(cause);
    expect(mappedTimeout).toBeInstanceOf(KeycloakConnectionTimeoutError);
    expect(mappedTimeout.httpStatus).toBe(504);
    expect(mappedTimeout.details).toEqual({ reason: 'timeout' });
  });

  it('falls back to alternate message fields', () => {
    expect(mapKeycloakFailure(failure({ status: 400, body: { error: 'oops' } })).message).toBe('oops');
    expect(mapKeycloakFailure(failure({ status: 400, body: 'plain text' })).message).toBe('Invalid argument');
  });
});
