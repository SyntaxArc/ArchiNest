import type { InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { LoggingConfigSection, OtelConfigSection } from '@archinest/core';
import type { DestinationStream } from 'pino';

export interface ObservabilityModuleOptions {
  config?: OtelConfigSection;
  logging?: LoggingConfigSection;
  requestIdHeader?: string;
  httpMetricsPrefix?: string;
  startSdk?: boolean;
  logDestination?: DestinationStream;
}

export interface ResolvedObservabilityOptions extends ObservabilityModuleOptions {
  config: OtelConfigSection;
}

export interface ObservabilityModuleFeatures {
  registerCls?: boolean;
  tracingInterceptor?: boolean;
  httpMetricsInterceptor?: boolean;
}

export type ObservabilityModuleForRootOptions = ObservabilityModuleOptions & ObservabilityModuleFeatures;

export interface ObservabilityModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'>, ObservabilityModuleFeatures {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => ObservabilityModuleOptions | Promise<ObservabilityModuleOptions>;
}
