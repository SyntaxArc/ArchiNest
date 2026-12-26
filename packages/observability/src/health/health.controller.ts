import { Public } from '@archinest/core';
import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { HealthService } from './health.service.js';
import type { HealthReport } from './health.service.js';

export interface HealthControllerOptions {
  path?: string;
  livenessPath?: string;
  readinessPath?: string;
  isPublic?: boolean;
}

export function createHealthController(options: HealthControllerOptions = {}): Type<unknown> {
  const path = options.path ?? 'health';
  const livenessPath = options.livenessPath ?? 'live';
  const readinessPath = options.readinessPath ?? 'ready';

  @Controller(path)
  class HealthController {
    constructor(@Inject(HealthService) private readonly health: HealthService) {}

    @Get(livenessPath)
    async liveness(): Promise<HealthReport> {
      const report = await this.health.liveness();
      if (report.status === 'down') throw new ServiceUnavailableException(report);
      return report;
    }

    @Get(readinessPath)
    async readiness(): Promise<HealthReport> {
      const report = await this.health.readiness();
      if (report.status === 'down') throw new ServiceUnavailableException(report);
      return report;
    }
  }

  if (options.isPublic !== false) Public()(HealthController);
  return HealthController;
}
