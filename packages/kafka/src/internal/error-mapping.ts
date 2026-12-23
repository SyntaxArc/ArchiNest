import { TimeoutError } from '@platformatic/kafka';
import {
  AlreadyExistsError,
  BaseError,
  ConfigurationError,
  ConnectionTimeoutError,
  InternalError,
  InvalidArgumentError,
  NetworkError,
  NotFoundError,
  PermissionDeniedError,
  ResourceExhaustedError,
  ServiceUnavailableError,
  UnauthenticatedError,
} from '@archinest/core';

const SERVICE = 'Kafka';

interface KafkaFailure {
  code?: unknown;
  apiId?: unknown;
  errors?: unknown;
  cause?: unknown;
}

const COORDINATOR_NOT_READY = ['COORDINATOR_NOT_AVAILABLE', 'COORDINATOR_LOAD_IN_PROGRESS', 'NOT_COORDINATOR'];

const AUTHORIZATION = [
  'TOPIC_AUTHORIZATION_FAILED',
  'GROUP_AUTHORIZATION_FAILED',
  'CLUSTER_AUTHORIZATION_FAILED',
  'TRANSACTIONAL_ID_AUTHORIZATION_FAILED',
];

function flatten(error: unknown, seen = new Set<unknown>()): KafkaFailure[] {
  if (typeof error !== 'object' || error === null || seen.has(error)) return [];
  seen.add(error);
  const failure = error as KafkaFailure;
  const nested = Array.isArray(failure.errors) ? (failure.errors as unknown[]) : [];
  return [failure, ...[...nested, failure.cause].flatMap((item) => flatten(item, seen))];
}

export function isCoordinatorNotReady(error: unknown): boolean {
  return protocolCodes(error).some((code) => COORDINATOR_NOT_READY.includes(code) || code === 'CONCURRENT_TRANSACTIONS');
}

export function isWithoutOngoingTransaction(error: unknown): boolean {
  return protocolCodes(error).includes('INVALID_TXN_STATE');
}

export function protocolCodes(error: unknown): string[] {
  return flatten(error).flatMap((item) => (typeof item.apiId === 'string' ? [item.apiId] : []));
}

function isNetworkFailure(failure: KafkaFailure): boolean {
  return failure.code === 'PLT_KFK_NETWORK' || (typeof failure.code === 'string' && /^E[A-Z]+$/.test(failure.code));
}

function byProtocolCode(code: string, operation: string, cause: unknown): BaseError | undefined {
  if (code === 'REQUEST_TIMED_OUT') return new ConnectionTimeoutError({ service: SERVICE }, { cause });
  if (code === 'NETWORK_EXCEPTION') return new NetworkError({ service: SERVICE }, { cause });
  if (code === 'BROKER_NOT_AVAILABLE' || COORDINATOR_NOT_READY.includes(code)) {
    return new ServiceUnavailableError({ service: SERVICE }, { cause });
  }
  if (code === 'SASL_AUTHENTICATION_FAILED') return new UnauthenticatedError({ service: SERVICE }, { cause });
  if (AUTHORIZATION.includes(code)) return new PermissionDeniedError({ operation }, { cause });
  if (code === 'INVALID_TOPIC_EXCEPTION') return new InvalidArgumentError({ argumentName: operation }, { cause });
  if (code === 'TOPIC_ALREADY_EXISTS') return new AlreadyExistsError({ resourceType: 'topic' }, { cause });
  if (code === 'UNKNOWN_TOPIC_OR_PARTITION') return new NotFoundError({ resourceType: 'topic' }, { cause });
  return undefined;
}

export function toKafkaError(error: unknown, operation: string): BaseError {
  if (error instanceof BaseError) return error;
  const failures = flatten(error);
  for (const code of protocolCodes(error)) {
    const mapped = byProtocolCode(code, operation, error);
    if (mapped !== undefined) return mapped;
  }
  const codes = new Set(failures.map((failure) => failure.code));
  if (codes.has('PLT_KFK_AUTHENTICATION')) return new UnauthenticatedError({ service: SERVICE }, { cause: error });
  if (codes.has('PLT_KFK_BUFFER_FULL')) return new ResourceExhaustedError({ resourceType: 'producer_queue' }, { cause: error });
  if (failures.some((failure) => failure instanceof TimeoutError)) {
    return new ConnectionTimeoutError({ service: SERVICE }, { cause: error });
  }
  const leaves = failures.filter((failure) => !Array.isArray(failure.errors) && failure.cause === undefined);
  if (failures.some(isNetworkFailure)) {
    const allDown = leaves.length > 1 && leaves.every(isNetworkFailure);
    return allDown
      ? new ServiceUnavailableError({ service: SERVICE }, { cause: error })
      : new NetworkError({ service: SERVICE }, { cause: error });
  }
  if (codes.has('PLT_KFK_USER')) return new InvalidArgumentError({ argumentName: operation }, { cause: error });
  return new InternalError({ operation }, { cause: error });
}

export function toKafkaConfigurationError(error: unknown, operation: string): BaseError {
  if (error instanceof BaseError) return error;
  if ((error as KafkaFailure | undefined)?.code === 'PLT_KFK_USER') {
    return new ConfigurationError({ operation }, { cause: error });
  }
  return toKafkaError(error, operation);
}
