import { Injectable } from '@nestjs/common';
import { HealthIndicator } from '../health/health-indicator.js';
import type { HealthIndicatorResult } from '../health/health-indicator.js';
import { ObservabilityService } from './observability.service.js';

@Injectable()
export class ObservabilityHealthIndicator extends HealthIndicator {
  readonly name = 'observability';

  constructor(private readonly observability: ObservabilityService) {
    super();
  }

  check(): HealthIndicatorResult {
    const status = this.observability.status();
    const healthy = !status.enabled || status.started;
    return {
      status: healthy ? 'up' : 'down',
      details: {
        enabled: status.enabled,
        started: status.started,
        instrumentations: status.instrumentations.enabled,
        exporters: status.exporters,
      },
    };
  }
}
