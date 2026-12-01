import {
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
} from '@archinest/core';
import type { BaseError, ErrorOptions } from '@archinest/core';

export type KeycloakRequestKind = 'token' | 'admin' | 'userinfo' | 'other';

export interface KeycloakFailure {
  status: number;
  body: unknown;
  kind: KeycloakRequestKind;
  method: string;
  path: string;
  creating?: boolean;
}

export class KeycloakHttpFailure extends Error {
  readonly failure: KeycloakFailure;

  constructor(failure: KeycloakFailure) {
    super(`Keycloak responded ${failure.status} for ${failure.method} ${failure.path}`);
    this.name = 'KeycloakHttpFailure';
    this.failure = failure;
  }
}

export class KeycloakNetworkFailure extends Error {
  readonly timedOut: boolean;

  constructor(method: string, path: string, timedOut: boolean, cause: unknown) {
    super(`${timedOut ? 'Timed out' : 'Network failure'} calling Keycloak ${method} ${path}`, { cause });
    this.name = 'KeycloakNetworkFailure';
    this.timedOut = timedOut;
  }
}

function readString(body: unknown, ...keys: string[]): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  for (const key of keys) {
    const value = (body as Record<string, unknown>)[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return undefined;
}

export function describeFailure(body: unknown): string | undefined {
  return readString(body, 'error_description', 'errorMessage', 'error', 'message');
}

export function mapKeycloakFailure(error: KeycloakHttpFailure | KeycloakNetworkFailure): BaseError {
  if (error instanceof KeycloakNetworkFailure) {
    return new KeycloakUnavailableError({ reason: error.timedOut ? 'timeout' : 'network' }, { cause: error });
  }
  const { status, body, kind, creating } = error.failure;
  const message = describeFailure(body);
  const oauthError = readString(body, 'error');
  const details: Record<string, unknown> = { status };
  if (status >= 400 && status < 500 && message !== undefined) details['reason'] = message;
  const options: ErrorOptions = { cause: error };
  const withMessage = message !== undefined && status < 500 ? { ...options, message } : options;

  if (kind === 'token' || kind === 'userinfo') {
    if (status === 400 || status === 401) {
      if (oauthError === 'invalid_client' || oauthError === 'unauthorized_client') {
        if (message !== undefined && /audience/i.test(message)) return new KeycloakBadRequestError(details, withMessage);
        return new KeycloakInternalError({ status, reason: oauthError }, { ...options, message: 'Keycloak client is not authorized' });
      }
      if (oauthError === 'invalid_request' || oauthError === 'unsupported_grant_type' || oauthError === 'invalid_scope') {
        return new KeycloakBadRequestError(details, withMessage);
      }
      if (kind === 'userinfo') return new KeycloakInvalidTokenError(details, options);
      return new KeycloakInvalidCredentialsError(details, options);
    }
  }
  if (kind === 'admin' && status === 401) {
    return new KeycloakInternalError({ status, reason: 'admin credentials rejected' }, { ...options, message: 'Keycloak admin credentials rejected' });
  }

  switch (status) {
    case 400:
      return new KeycloakBadRequestError(details, withMessage);
    case 401:
      return new KeycloakInvalidTokenError(details, options);
    case 403:
      return new KeycloakInsufficientPermissionsError(details, options);
    case 404:
      return new KeycloakResourceNotFoundError(details, options);
    case 409:
      return creating === true
        ? new KeycloakResourceExistsError(details, withMessage)
        : new KeycloakConflictError(details, withMessage);
    case 429:
      return new KeycloakRateLimitedError({ status }, options);
    case 502:
    case 503:
    case 504:
      return new KeycloakUnavailableError({ status }, options);
    default:
      return status >= 500
        ? new KeycloakInternalError({ status }, options)
        : new KeycloakBadRequestError(details, withMessage);
  }
}
