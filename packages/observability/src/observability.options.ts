import type { InjectionToken, ModuleMetadata, OptionalFactoryDependency } from '@nestjs/common';
import type { AppConfigSection, LoggingConfigSection } from '@archinest/core';
import type { DestinationStream } from 'pino';
import type { ObservabilityConfigSection } from './configs/observability.section.js';

export interface ObservabilityModuleOptions {
  config: ObservabilityConfigSection;
  logging?: LoggingConfigSection;
  app?: AppConfigSection;
  requestIdHeader?: string;
  httpMetricsPrefix?: string;
  startSdk?: boolean;
  logDestination?: DestinationStream;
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
