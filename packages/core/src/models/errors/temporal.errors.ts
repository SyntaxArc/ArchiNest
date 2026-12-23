import { BaseError } from './base.error.js';

export class TemporalError extends BaseError {
  static override readonly code: string = 'TEMPORAL_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly grpcStatus: number = 13;
  static override readonly defaultMessage: string = 'Temporal error occurred';
}

export class WorkerConnectionError extends TemporalError {
  static override readonly code: string = 'WORKER_CONNECTION_ERROR';
  static override readonly httpStatus: number = 503;
  static override readonly grpcStatus: number = 14;
  static override readonly defaultMessage: string = 'Failed to connect to Temporal server';
}

export class WorkerShutdownError extends TemporalError {
  static override readonly code: string = 'WORKER_SHUTDOWN_ERROR';
  static override readonly httpStatus: number = 500;
  static override readonly defaultMessage: string = 'Failed to shutdown Temporal worker gracefully';
}
