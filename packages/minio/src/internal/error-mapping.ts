import {
  AlreadyExistsError,
  BaseError,
  ConnectionTimeoutError,
  InternalError,
  InvalidArgumentError,
  NetworkError,
  NotFoundError,
  PermissionDeniedError,
  ResourceExhaustedError,
  StorageError,
} from '@archinest/core';

const SERVICE = 'S3';

const OBJECT_OPERATIONS: ReadonlySet<string> = new Set([
  'copyObject',
  'getObject',
  'getObjectStream',
  'getObjectTags',
  'objectExists',
  'removeObjectTags',
  'removeObjectVersion',
  'setObjectTags',
  'statObject',
  'presignedGetObject',
]);

const NETWORK_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);

interface S3Failure {
  name?: string;
  message?: string;
  code?: string;
  $metadata?: { httpStatusCode?: number };
}

function connectionError(failure: S3Failure, cause: unknown): BaseError | undefined {
  if (failure.name === 'TimeoutError' || failure.code === 'ETIMEDOUT') {
    return new ConnectionTimeoutError({ service: SERVICE }, { cause });
  }
  if (NETWORK_CODES.has(failure.code ?? '') || /socket hang up/i.test(failure.message ?? '')) {
    return new NetworkError({ service: SERVICE }, { cause });
  }
  return undefined;
}

function serviceError(code: string, status: number, operation: string, cause: unknown): BaseError {
  switch (code) {
    case 'NoSuchBucket':
      return new NotFoundError({ resourceType: 'bucket' }, { cause });
    case 'NoSuchKey':
    case 'NoSuchObject':
      return new NotFoundError({ resourceType: 'object' }, { cause });
    case 'BucketAlreadyOwnedByYou':
    case 'BucketAlreadyExists':
      return new AlreadyExistsError({ resourceType: 'bucket' }, { cause });
    case 'AccessDenied':
    case 'Forbidden':
      return new PermissionDeniedError({ operation }, { cause });
    case 'QuotaExceeded':
    case 'LimitExceeded':
    case 'TooManyBuckets':
      return new ResourceExhaustedError({ resourceType: 'storage' }, { cause });
    case 'InvalidArgument':
    case 'InvalidParameterValue':
    case 'InvalidRequest':
      return new InvalidArgumentError({ argumentName: operation }, { cause });
  }
  if (status === 404 && (code === 'NotFound' || code === 'UnknownError')) {
    return new NotFoundError({ resourceType: OBJECT_OPERATIONS.has(operation) ? 'object' : 'bucket' }, { cause });
  }
  if (status === 403) return new PermissionDeniedError({ operation }, { cause });
  return new StorageError({ operation, errorCode: code }, { cause });
}

export function errorCodeOf(error: unknown): string {
  return error instanceof Error ? error.name : '';
}

export function statusOf(error: unknown): number {
  return (error as S3Failure | undefined)?.$metadata?.httpStatusCode ?? 0;
}

export function toMinioError(error: unknown, operation: string): BaseError {
  if (error instanceof BaseError) return error;
  if (!(error instanceof Error)) return new InternalError({ component: operation }, { cause: error });
  const failure = error as S3Failure;
  const connection = connectionError(failure, error);
  if (connection !== undefined) return connection;
  const status = statusOf(error);
  if (status >= 300) return serviceError(error.name, status, operation, error);
  return new InternalError({ component: operation }, { cause: error });
}

export async function guarded<T>(operation: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toMinioError(error, operation);
  }
}
