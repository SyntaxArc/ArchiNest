import { Connection, type Client, type ClientInterceptors, type ClientOptions } from '@temporalio/client';
import type { DataConverter } from '@temporalio/common';
import { WorkerConnectionError } from '@archinest/core';
import type { OtelConfigSection, TemporalConfigSection } from '@archinest/core';
import { connectionOptions } from '../internal/connection-options.js';
import { errorTypeOf } from '../internal/error-mapping.js';
import { installMetricsRuntime } from '../runtime/metrics-runtime.js';
import type { TemporalInterceptors, TemporalTracing } from '../tracing/temporal-tracing.js';
import { clientInterceptors, tracingEnabled } from '../tracing/temporal-tracing.js';

export interface TemporalAdapterOptions {
  dataConverter?: DataConverter;
  interceptors?: TemporalInterceptors;
  otel?: OtelConfigSection;
  tracing?: TemporalTracing;
}

export interface TemporalClientFactory {
  (options: ClientOptions): Client;
}

export class TemporalConnection {
  private pending: Promise<Client> | undefined;

  constructor(
    private readonly config: TemporalConfigSection,
    private readonly options: TemporalAdapterOptions,
    private readonly createClient: TemporalClientFactory,
  ) {}

  client(): Promise<Client> {
    this.pending ??= this.connect().catch((error: unknown) => {
      this.pending = undefined;
      throw error;
    });
    return this.pending;
  }

  clientOptions(): ClientOptions {
    const interceptors: ClientInterceptors = clientInterceptors(this.options.interceptors, tracingEnabled(this.options));
    return {
      namespace: this.config.NAMESPACE,
      interceptors,
      ...(this.config.CLIENT_IDENTITY === '' ? {} : { identity: this.config.CLIENT_IDENTITY }),
      ...(this.options.dataConverter === undefined ? {} : { dataConverter: this.options.dataConverter }),
    };
  }

  async close(): Promise<void> {
    const pending = this.pending;
    this.pending = undefined;
    const client = await pending?.catch(() => undefined);
    await client?.connection.close();
  }

  private async connect(): Promise<Client> {
    try {
      installMetricsRuntime(this.config, this.options.otel);
      const options = connectionOptions(this.config);
      const connection = this.config.LAZY_CONNECT ? Connection.lazy(options) : await Connection.connect(options);
      return this.createClient({ ...this.clientOptions(), connection });
    } catch (error) {
      throw new WorkerConnectionError(
        { server: `${this.config.HOST}:${this.config.PORT}`, namespace: this.config.NAMESPACE, errorType: errorTypeOf(error) },
        { cause: error },
      );
    }
  }
}
