import { errors } from '@elastic/elasticsearch';
import {
  AlreadyExistsError,
  BadGatewayError,
  BaseError,
  ConflictError,
  ConnectionTimeoutError,
  GatewayTimeoutError,
  InternalError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitExceededError,
  ServiceUnavailableError,
  UnauthenticatedError,
} from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

type ErrorClass = new (details?: ErrorDetails, options?: ErrorOptions) => BaseError;

const STATUS_ERRORS: Readonly<Record<number, ErrorClass>> = {
  400: InvalidArgumentError,
  401: UnauthenticatedError,
  403: PermissionDeniedError,
  404: NotFoundError,
  409: ConflictError,
  429: RateLimitExceededError,
  502: BadGatewayError,
  503: ServiceUnavailableError,
  504: GatewayTimeoutError,
};

export function errorForStatus(status: number | undefined, type: unknown, options: ErrorOptions = {}): BaseError {
  if (type === 'resource_already_exists_exception') return new AlreadyExistsError(undefined, options);
  const ErrorType = STATUS_ERRORS[status ?? 0] ?? InternalError;
  return new ErrorType(undefined, options);
}

export function toElasticsearchError(error: unknown): unknown {
  if (error instanceof BaseError) return error;
  const options = { cause: error };
  if (error instanceof errors.ResponseError) {
    const body = error.meta.body as { error?: { type?: unknown } } | undefined;
    return errorForStatus(error.meta.statusCode ?? undefined, body?.error?.type, options);
  }
  if (error instanceof errors.TimeoutError) return new ConnectionTimeoutError({ service: 'Elasticsearch' }, options);
  if (error instanceof errors.ConnectionError || error instanceof errors.NoLivingConnectionsError) {
    return new ServiceUnavailableError({ service: 'Elasticsearch' }, options);
  }
  if (error instanceof errors.ElasticsearchClientError) return new InternalError(undefined, options);
  return error;
}
