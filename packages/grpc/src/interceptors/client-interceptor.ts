import { InterceptingCall, Metadata } from '@grpc/grpc-js';
import type { CallCredentials, InterceptingListener, Interceptor, InterceptorOptions, NextCall } from '@grpc/grpc-js';

export interface ClientCallDetails {
  readonly method: string;
  timeoutSeconds: number | undefined;
  metadata: Metadata;
  credentials: CallCredentials | undefined;
}

type InterceptingCallInterface = ConstructorParameters<typeof InterceptingCall>[0];
type MessageContext = Parameters<InterceptingCallInterface['sendMessageWithContext']>[0];

function secondsUntil(deadline: InterceptorOptions['deadline']): number | undefined {
  if (deadline === undefined) return undefined;
  const epoch = deadline instanceof Date ? deadline.getTime() : deadline;
  return Number.isFinite(epoch) ? Math.max(0, epoch - Date.now()) / 1000 : undefined;
}

class DeferredCall implements InterceptingCallInterface {
  private call: InterceptingCallInterface | undefined;
  private cancelled: [Parameters<InterceptingCallInterface['cancelWithStatus']>[0], string] | undefined;

  constructor(private readonly create: (metadata: Metadata, listener: InterceptingListener) => InterceptingCallInterface) {}

  start(metadata: Metadata, listener?: Partial<InterceptingListener>): void {
    this.call = this.create(metadata, listener as InterceptingListener);
    if (this.cancelled !== undefined) this.call.cancelWithStatus(...this.cancelled);
  }

  cancelWithStatus(...reason: Parameters<InterceptingCallInterface['cancelWithStatus']>): void {
    if (this.call === undefined) this.cancelled = reason;
    else this.call.cancelWithStatus(...reason);
  }

  getPeer(): string {
    return this.call?.getPeer() ?? 'unknown';
  }

  sendMessageWithContext(context: MessageContext, message: unknown): void {
    this.call?.sendMessageWithContext(context, message);
  }

  sendMessage(message: unknown): void {
    this.call?.sendMessage(message);
  }

  startRead(): void {
    this.call?.startRead();
  }

  halfClose(): void {
    this.call?.halfClose();
  }

  getAuthContext(): ReturnType<InterceptingCallInterface['getAuthContext']> {
    return this.call?.getAuthContext() ?? null;
  }
}

export abstract class GrpcClientInterceptor {
  abstract intercept(details: ClientCallDetails): ClientCallDetails;

  asInterceptor(): Interceptor {
    return (options: InterceptorOptions, nextCall: NextCall) =>
      new InterceptingCall(
        new DeferredCall((metadata, listener) => {
          const details = this.intercept({
            method: options.method_definition.path,
            timeoutSeconds: secondsUntil(options.deadline),
            metadata,
            credentials: options.credentials,
          });
          const next = nextCall({
            ...options,
            ...(details.timeoutSeconds === undefined ? {} : { deadline: Date.now() + details.timeoutSeconds * 1000 }),
            ...(details.credentials === undefined ? {} : { credentials: details.credentials }),
          });
          next.start(details.metadata, listener);
          return next;
        }),
      );
  }
}
