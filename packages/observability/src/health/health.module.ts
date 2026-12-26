import { Module } from '@nestjs/common';
import type { DynamicModule, InjectionToken, ModuleMetadata, Provider, Type } from '@nestjs/common';
import { createHealthController } from './health.controller.js';
import type { HealthControllerOptions } from './health.controller.js';
import { AdapterHealthIndicator, HealthIndicator, healthIndicator } from './health-indicator.js';
import type { AdapterProbes } from './health-indicator.js';
import { HEALTH_REGISTRY, HealthService } from './health.service.js';
import type { HealthRegistry } from './health.service.js';

export interface NamedAdapter {
  name: string;
  adapter: InjectionToken;
}

export type HealthIndicatorSource = HealthIndicator | Type<HealthIndicator> | InjectionToken | NamedAdapter;

export interface HealthModuleOptions extends HealthControllerOptions, Pick<ModuleMetadata, 'imports'> {
  liveness?: readonly HealthIndicatorSource[];
  readiness?: readonly HealthIndicatorSource[];
  timeoutMs?: number;
  exposeErrors?: boolean;
}

type InjectedSource = Exclude<HealthIndicatorSource, HealthIndicator>;

function isInjected(source: HealthIndicatorSource): source is InjectedSource {
  return typeof source !== 'object' || 'adapter' in source;
}

function tokenOf(source: InjectedSource): InjectionToken {
  return typeof source === 'object' ? source.adapter : source;
}

function nameOf(source: InjectedSource): string {
  if (typeof source === 'object') return source.name;
  const text = typeof source === 'function' ? source.name : typeof source === 'symbol' ? (source.description ?? '') : source;
  return text.replace(/(Adapter)?(Port|Mock)?$/, '').toLowerCase();
}

function isIndicatorClass(token: InjectionToken): token is Type<HealthIndicator> {
  return typeof token === 'function' && token.prototype instanceof HealthIndicator;
}

function named(name: string, indicator: HealthIndicator): HealthIndicator {
  return indicator.name === name ? indicator : healthIndicator(name, () => indicator.check());
}

function distinct(probe: string, indicators: HealthIndicator[]): HealthIndicator[] {
  const names = indicators.map((indicator) => indicator.name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated === undefined) return indicators;
  throw new TypeError(`Two ${probe} checks are named ${repeated}; give one a name of its own with { name, adapter }`);
}

@Module({})
export class HealthModule {
  static register(options: HealthModuleOptions = {}): DynamicModule {
    const liveness = options.liveness ?? [];
    const readiness = options.readiness ?? [];
    const tokens = [...new Set([...liveness, ...readiness].filter(isInjected).map(tokenOf))];
    const providers: Provider[] = [
      ...tokens.filter(isIndicatorClass),
      {
        provide: HEALTH_REGISTRY,
        useFactory: (...resolved: unknown[]): HealthRegistry => {
          const indicatorOf = (source: HealthIndicatorSource): HealthIndicator => {
            if (!isInjected(source)) return source;
            const instance = resolved[tokens.indexOf(tokenOf(source))];
            if (!(instance instanceof HealthIndicator)) return new AdapterHealthIndicator(nameOf(source), instance as AdapterProbes);
            return typeof source === 'object' ? named(source.name, instance) : instance;
          };
          return {
            liveness: distinct('liveness', liveness.map(indicatorOf)),
            readiness: distinct('readiness', readiness.map(indicatorOf)),
            timeoutMs: options.timeoutMs ?? 3000,
            exposeErrors: options.exposeErrors ?? false,
          };
        },
        inject: tokens,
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
