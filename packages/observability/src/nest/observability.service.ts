import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { OBSERVABILITY_OPTIONS } from './observability.tokens.js';
import type { ResolvedObservabilityOptions } from './observability.options.js';
import { resolveService } from '../sdk/building-blocks/resource.js';
import { getObservability, shutdownObservability } from '../sdk/start.js';

export interface ObservabilityStatus {
  enabled: boolean;
  started: boolean;
  service: { name: string; version: string | undefined; environment: string | undefined };
  instrumentations: { enabled: string[]; unavailable: string[] };
  exporters: { traces?: string; metrics?: string; logs?: string };
}

@Injectable()
export class ObservabilityService implements OnApplicationShutdown {
  constructor(@Inject(OBSERVABILITY_OPTIONS) private readonly options: ResolvedObservabilityOptions) {}

  async onApplicationShutdown(): Promise<void> {
    await shutdownObservability();
  }

  status(): ObservabilityStatus {
    const { config } = this.options;
    const handle = getObservability();
    const exporters: ObservabilityStatus['exporters'] = {};
    for (const [signal, target] of Object.entries(handle?.targets ?? {})) {
      exporters[signal as 'traces' | 'metrics' | 'logs'] = `${target.protocol} ${target.url} (${target.source})`;
    }
    return {
      enabled: config.IS_ENABLED,
      started: handle?.started ?? false,
      service: resolveService(config),
      instrumentations: handle?.instrumentations ?? { enabled: [], unavailable: [] },
      exporters,
    };
  }

  flush(): Promise<void> {
    return getObservability()?.forceFlush() ?? Promise.resolve();
  }
}
