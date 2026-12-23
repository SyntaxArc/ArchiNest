import { ServerInterceptingCall, status } from '@grpc/grpc-js';
import type { ServerInterceptor } from '@grpc/grpc-js';
import { metrics } from '@opentelemetry/api';
import type { Histogram, MeterProvider, UpDownCounter } from '@opentelemetry/api';

export interface GrpcMetricsOptions {
  meterProvider?: MeterProvider;
  durationBuckets?: readonly number[];
}

const METER_NAME = 'archinest.grpc';
const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const SERVER_ERRORS: ReadonlySet<status> = new Set([
  status.UNKNOWN,
  status.DEADLINE_EXCEEDED,
  status.UNIMPLEMENTED,
  status.INTERNAL,
  status.UNAVAILABLE,
  status.DATA_LOSS,
]);

interface Instruments {
  duration: Histogram;
  active: UpDownCounter;
}

function createInstruments(provider: MeterProvider, buckets: readonly number[]): Instruments {
  const meter = provider.getMeter(METER_NAME);
  return {
    duration: meter.createHistogram('rpc.server.call.duration', {
      unit: 's',
      description: 'gRPC server call duration',
      advice: { explicitBucketBoundaries: [...buckets] },
    }),
    active: meter.createUpDownCounter('rpc.server.active_requests', {
      unit: '{request}',
      description: 'Number of active gRPC server requests',
    }),
  };
}

function trackCall(instruments: Instruments, path: string): (code: status) => void {
  const attributes = { 'rpc.system.name': 'grpc', 'rpc.method': path.replace(/^\//, '') };
  const started = performance.now();
  let finished = false;
  instruments.active.add(1, attributes);
  return (code) => {
    if (finished) return;
    finished = true;
    instruments.active.add(-1, attributes);
    instruments.duration.record((performance.now() - started) / 1000, {
      ...attributes,
      'rpc.response.status_code': status[code],
      ...(SERVER_ERRORS.has(code) ? { 'error.type': status[code] } : {}),
    });
  };
}

export function grpcServerMetricsInterceptor(options: GrpcMetricsOptions = {}): ServerInterceptor {
  let instruments: Instruments | undefined;
  return (method, call) => {
    instruments ??= createInstruments(
      options.meterProvider ?? metrics.getMeterProvider(),
      options.durationBuckets ?? DURATION_BUCKETS,
    );
    const finish = trackCall(instruments, method.path);
    return new ServerInterceptingCall(call, {
      start: (next) => next({ onCancel: () => finish(status.CANCELLED) }),
      sendStatus: (reply, next) => {
        finish(reply.code);
        next(reply);
      },
    });
  };
}
