import {
  ClientAlreadyExistsError,
  KeycloakBadRequestError,
  KeycloakConnectionTimeoutError,
  KeycloakConflictError,
  KeycloakInsufficientPermissionsError,
  KeycloakInternalError,
  KeycloakInvalidCredentialsError,
  KeycloakInvalidTokenError,
  KeycloakRateLimitedError,
  KeycloakResourceExistsError,
  KeycloakResourceNotFoundError,
  KeycloakUnavailableError,
  PasswordPolicyError,
  RealmAlreadyExistsError,
  RoleAlreadyExistsError,
  UserAlreadyExistsError,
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

const PASSWORD_POLICY = /invalid password|password policy|minimum length|password must/i;
const REALM = /^\/admin\/realms(\/[^/]+)?$/;
const RESOURCES = [
  [/\/roles(-by-id)?(\/[^/]+)?$/, RoleAlreadyExistsError],
  [/\/clients(\/[^/]+)?$/, ClientAlreadyExistsError],
  [/\/users(\/[^/]+)?$/, UserAlreadyExistsError],
  [REALM, RealmAlreadyExistsError],
] as const;

function existsErrorFor(isDuplicate: boolean, path: string, message: string) {
  if (/user exists with same/i.test(message)) return UserAlreadyExistsError;
  if (!isDuplicate && !/already exists/i.test(message)) return undefined;
  return RESOURCES.find(([pattern]) => pattern.test(path))?.[1];
}

export function mapKeycloakFailure(error: KeycloakHttpFailure | KeycloakNetworkFailure): BaseError {
  if (error instanceof KeycloakNetworkFailure) {
    return error.timedOut
      ? new KeycloakConnectionTimeoutError({ reason: 'timeout' }, { cause: error })
      : new KeycloakUnavailableError({ reason: 'network' }, { cause: error });
  }
  const { status, body, kind, creating, method, path } = error.failure;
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
  if (kind === 'admin' && status < 500) {
    const writes = method === 'POST' || method === 'PUT';
    const ExistsError = writes ? existsErrorFor(status === 409 && creating === true, path, message ?? '') : undefined;
    if (ExistsError !== undefined) return new ExistsError(details, withMessage);
    if (PASSWORD_POLICY.test(message ?? '')) return new PasswordPolicyError(details, withMessage);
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
