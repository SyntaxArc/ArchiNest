import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ObservabilityModule } from '@archinest/observability';
import { AppConfig } from '../app.config.js';
import { AppConfigModule } from './config.module.js';

@Module({})
export class TelemetryModule {
  static register(override?: DynamicModule): DynamicModule {
    return {
      module: TelemetryModule,
      imports: [
        override ??
          ObservabilityModule.forRootAsync({
            imports: [AppConfigModule],
            inject: [AppConfig],
            useFactory: (config: AppConfig) => ({ config: config.OTEL, logging: config.LOGGING, app: config.APP }),
            registerCls: false,
          }),
      ],
    };
  }
}
