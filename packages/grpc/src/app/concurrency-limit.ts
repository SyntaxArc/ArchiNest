import { ResponderBuilder, ServerInterceptingCall, ServerListenerBuilder, status } from '@grpc/grpc-js';
import type { ServerInterceptor } from '@grpc/grpc-js';

export function concurrencyLimit(maximum: number): ServerInterceptor {
  let running = 0;
  return (_method, call) => {
    let admitted = false;
    const release = (): void => {
      if (!admitted) return;
      admitted = false;
      running -= 1;
    };
    const responder = new ResponderBuilder()
      .withStart((next) => {
        next(
          new ServerListenerBuilder()
            .withOnReceiveMetadata((metadata, proceed) => {
              if (running >= maximum) {
                call.sendStatus({ code: status.RESOURCE_EXHAUSTED, details: 'Concurrent RPC limit exceeded!' });
                return;
              }
              running += 1;
              admitted = true;
              proceed(metadata);
            })
            .withOnCancel(release)
            .build(),
        );
      })
      .withSendStatus((result, next) => {
        release();
        next(result);
      })
      .build();
    return new ServerInterceptingCall(call, responder);
  };
}
