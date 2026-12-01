import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { OBSERVABILITY_OPTIONS } from './observability.tokens.js';
import type { ObservabilityModuleOptions } from './observability.options.js';
import { resolveService } from '../sdk/building-blocks/resource.js';
import { getObservability, isObservabilityStarted, shutdownObservability, startObservability } from '../sdk/start.js';

export interface ObservabilityStatus {
  enabled: boolean;
  started: boolean;
  service: { name: string; version: string | undefined; environment: string | undefined };
  instrumentations: { enabled: string[]; unavailable: string[] };
  exporters: { traces?: string; metrics?: string; logs?: string };
}

@Injectable()
export class ObservabilityService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Observability');

  constructor(@Inject(OBSERVABILITY_OPTIONS) private readonly options: ObservabilityModuleOptions) {}

  onModuleInit(): void {
    const { config, app, startSdk } = this.options;
    if (!config.IS_ENABLED || startSdk === false || isObservabilityStarted()) return;
    this.logger.warn(
      "OpenTelemetry SDK was not started before the application; starting it now. Modules imported earlier (http, pg, ioredis) are not instrumented. Import '@archinest/observability/register' first.",
    );
    startObservability(config, app === undefined ? {} : { app });
  }

  async onApplicationShutdown(): Promise<void> {
    await shutdownObservability();
  }

  status(): ObservabilityStatus {
    const { config, app } = this.options;
    const handle = getObservability();
    const exporters: ObservabilityStatus['exporters'] = {};
    for (const [signal, target] of Object.entries(handle?.targets ?? {})) {
      exporters[signal as 'traces' | 'metrics' | 'logs'] = `${target.protocol} ${target.url} (${target.source})`;
    }
    return {
      enabled: config.IS_ENABLED,
      started: handle?.started ?? false,
      service: resolveService(config, app),
      instrumentations: handle?.instrumentations ?? { enabled: [], unavailable: [] },
      exporters,
    };
  }

  flush(): Promise<void> {
    return getObservability()?.forceFlush() ?? Promise.resolve();
  }
}
