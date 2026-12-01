import { Module } from '@nestjs/common';
import type { DynamicModule, ModuleMetadata, Provider, Type } from '@nestjs/common';
import { createHealthController } from './health.controller.js';
import type { HealthControllerOptions } from './health.controller.js';
import type { HealthIndicator } from './health-indicator.js';
import { HEALTH_REGISTRY, HealthService } from './health.service.js';
import type { HealthRegistry } from './health.service.js';

export type HealthIndicatorSource = Type<HealthIndicator> | HealthIndicator;

export interface HealthModuleOptions extends HealthControllerOptions, Pick<ModuleMetadata, 'imports'> {
  liveness?: readonly HealthIndicatorSource[];
  readiness?: readonly HealthIndicatorSource[];
  timeoutMs?: number;
  exposeErrors?: boolean;
}

@Module({})
export class HealthModule {
  static register(options: HealthModuleOptions = {}): DynamicModule {
    const liveness = options.liveness ?? [];
    const readiness = options.readiness ?? [];
    const classes: Type<HealthIndicator>[] = [];
    for (const source of [...liveness, ...readiness]) {
      if (typeof source === 'function' && !classes.includes(source)) classes.push(source);
    }
    const providers: Provider[] = [
      ...classes,
      {
        provide: HEALTH_REGISTRY,
        useFactory: (...resolved: HealthIndicator[]): HealthRegistry => {
          const resolve = (source: HealthIndicatorSource): HealthIndicator =>
            typeof source === 'function' ? (resolved[classes.indexOf(source)] as HealthIndicator) : source;
          return {
            liveness: liveness.map(resolve),
            readiness: readiness.map(resolve),
            timeoutMs: options.timeoutMs ?? 3000,
            exposeErrors: options.exposeErrors ?? false,
          };
        },
        inject: classes,
      },
      HealthService,
    ];
    return {
      module: HealthModule,
      imports: options.imports ?? [],
      controllers: [createHealthController(options)],
      providers,
      exports: [HealthService],
    };
  }
}
