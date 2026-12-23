import { isGrpcServiceError, NamespaceNotFoundError, ScheduleAlreadyRunning, ScheduleNotFoundError, ServiceError } from '@temporalio/client';
import { WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError } from '@temporalio/common';
import {
  AlreadyExistsError,
  BaseError,
  DeadlineExceededError,
  NotFoundError,
  TemporalError,
  UnavailableError,
} from '@archinest/core';

const GRPC_DEADLINE_EXCEEDED = 4;
const GRPC_NOT_FOUND = 5;
const GRPC_ALREADY_EXISTS = 6;
const GRPC_UNAVAILABLE = 14;

export function mapTemporalError(error: unknown, operation: string, id: string | undefined): unknown {
  if (error instanceof BaseError) return error;
  const context = { operation, id };
  if (error instanceof WorkflowExecutionAlreadyStartedError) {
    return new AlreadyExistsError({ ...context, run_id: error.runId }, { cause: error });
  }
  if (error instanceof ScheduleAlreadyRunning) return new AlreadyExistsError(context, { cause: error });
  if (error instanceof WorkflowNotFoundError || error instanceof ScheduleNotFoundError || error instanceof NamespaceNotFoundError) {
    return new NotFoundError(context, { cause: error });
  }
  const grpc = error instanceof ServiceError ? error.cause : error;
  if (isGrpcServiceError(grpc)) return fromStatus(grpc.code, context, error);
  return error instanceof ServiceError ? new TemporalError(context, { cause: error }) : error;
}

function fromStatus(status: number, context: Record<string, unknown>, cause: unknown): BaseError {
  const details = { ...context, status };
  if (status === GRPC_NOT_FOUND) return new NotFoundError(details, { cause });
  if (status === GRPC_ALREADY_EXISTS) return new AlreadyExistsError(details, { cause });
  if (status === GRPC_UNAVAILABLE) return new UnavailableError({ ...details, resource: 'temporal' }, { cause });
  if (status === GRPC_DEADLINE_EXCEEDED) return new DeadlineExceededError(details, { cause });
  return new TemporalError(details, { cause });
}

export async function mapped<T>(operation: string, id: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw mapTemporalError(error, operation, id);
  }
}

export function errorTypeOf(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}
