import { BaseError } from '@archinest/core';
import { InterceptingCall, Metadata, status } from '@grpc/grpc-js';
import type { CallCredentials, InterceptingListener, Interceptor, InterceptorOptions, NextCall, StatusObject } from '@grpc/grpc-js';
import { grpcStatusCode } from '../errors/status-error.js';

export interface ClientCallDetails {
  readonly method: string;
  timeoutSeconds: number | undefined;
  metadata: Metadata;
  credentials: CallCredentials | undefined;
  waitForReady: boolean | undefined;
}

type InterceptingCallInterface = ConstructorParameters<typeof InterceptingCall>[0];
type MessageContext = Parameters<InterceptingCallInterface['sendMessageWithContext']>[0];
type CancelReason = Parameters<InterceptingCallInterface['cancelWithStatus']>;

function secondsUntil(deadline: InterceptorOptions['deadline']): number | undefined {
  if (deadline === undefined) return undefined;
  const epoch = deadline instanceof Date ? deadline.getTime() : deadline;
  return Number.isFinite(epoch) ? Math.max(0, epoch - Date.now()) / 1000 : undefined;
}

function failureStatus(error: unknown): StatusObject {
  const code = error instanceof BaseError ? error.grpcStatus : (error as { code?: unknown } | undefined)?.code;
  return {
    code: typeof code === 'number' ? grpcStatusCode(code) : status.INTERNAL,
    details: error instanceof Error ? error.message : String(error),
    metadata: new Metadata(),
  };
}

class InterceptedCall implements InterceptingCallInterface {
  private call: InterceptingCallInterface | undefined;
  private details: ClientCallDetails | undefined;
  private listener: InterceptingListener | undefined;
  private outgoing: Promise<void> = Promise.resolve();
  private incoming: Promise<void> = Promise.resolve();
  private failure: StatusObject | undefined;
  private finished = false;

  constructor(
    private readonly interceptor: GrpcClientInterceptor,
    private readonly options: InterceptorOptions,
    private readonly nextCall: NextCall,
  ) {}

  start(metadata: Metadata, listener?: Partial<InterceptingListener>): void {
    this.listener = listener as InterceptingListener;
    if (this.failure !== undefined) this.finish(this.failure);
    else this.send(() => this.open(metadata));
  }

  cancelWithStatus(...[code, details]: CancelReason): void {
    if (this.call !== undefined) {
      this.call.cancelWithStatus(code, details);
      return;
    }
    this.failure = { code, details, metadata: new Metadata() };
    if (this.listener !== undefined) this.finish(this.failure);
  }

  sendMessageWithContext(context: MessageContext, message: unknown): void {
    this.send(async () => {
      const request = await this.interceptor.interceptRequest(message, this.requireDetails());
      this.call?.sendMessageWithContext(context, request);
    });
  }

  sendMessage(message: unknown): void {
    this.sendMessageWithContext({}, message);
  }

  startRead(): void {
    this.send(() => this.call?.startRead());
  }

  halfClose(): void {
    this.send(() => this.call?.halfClose());
  }

  getPeer(): string {
    return this.call?.getPeer() ?? 'unknown';
  }

  getAuthContext(): ReturnType<InterceptingCallInterface['getAuthContext']> {
    return this.call?.getAuthContext() ?? null;
  }

  private send(step: () => unknown): void {
    this.outgoing = this.outgoing.then(async () => {
      if (this.failure !== undefined) return;
      try {
        await step();
      } catch (error) {
        this.fail(error);
      }
    });
  }

  private receive(step: () => unknown): void {
    this.incoming = this.incoming.then(async () => {
      try {
        await step();
      } catch (error) {
        this.fail(error);
      }
    });
  }

  private async open(metadata: Metadata): Promise<void> {
    const details = await this.interceptor.intercept({
      method: this.options.method_definition.path,
      timeoutSeconds: secondsUntil(this.options.deadline),
      metadata,
      credentials: this.options.credentials,
      waitForReady: metadata.getOptions().waitForReady,
    });
    if (this.failure !== undefined) return;
    if (details.waitForReady !== undefined) details.metadata.setOptions({ ...details.metadata.getOptions(), waitForReady: details.waitForReady });
    this.details = details;
    this.call = this.nextCall({
      ...this.options,
      ...(details.timeoutSeconds === undefined ? {} : { deadline: Date.now() + details.timeoutSeconds * 1000 }),
      ...(details.credentials === undefined ? {} : { credentials: details.credentials }),
    });
    this.call.start(details.metadata, {
      onReceiveMetadata: (received) => this.receive(() => this.listener?.onReceiveMetadata(received)),
      onReceiveMessage: (message) => this.receive(() => this.deliver(message)),
      onReceiveStatus: (received) => this.receive(() => this.conclude(received)),
    });
  }

  private async deliver(message: unknown): Promise<void> {
    if (this.failure !== undefined) return;
    const response: unknown = message === null ? message : await this.interceptor.interceptResponse(message, this.requireDetails());
    this.listener?.onReceiveMessage(response);
  }

  private async conclude(received: StatusObject): Promise<void> {
    this.finish(this.failure ?? (await this.interceptor.interceptStatus(received, this.requireDetails())));
  }

  private fail(error: unknown): void {
    this.failure ??= failureStatus(error);
    this.call?.cancelWithStatus(this.failure.code, this.failure.details);
    this.finish(this.failure);
  }

  private finish(result: StatusObject): void {
    if (this.finished) return;
    this.finished = true;
    this.listener?.onReceiveStatus(result);
  }

  private requireDetails(): ClientCallDetails {
    if (this.details === undefined) throw new Error('The gRPC call has not started');
    return this.details;
  }
}

export abstract class GrpcClientInterceptor {
  abstract intercept(details: ClientCallDetails): ClientCallDetails | Promise<ClientCallDetails>;

  interceptRequest(request: unknown, _details: ClientCallDetails): unknown {
    return request;
  }

  interceptResponse(response: unknown, _details: ClientCallDetails): unknown {
    return response;
  }

  interceptStatus(result: StatusObject, _details: ClientCallDetails): StatusObject | Promise<StatusObject> {
    return result;
  }

  asInterceptor(): Interceptor {
    return (options: InterceptorOptions, nextCall: NextCall) => new InterceptingCall(new InterceptedCall(this, options, nextCall));
  }
}
