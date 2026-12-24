import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ObservabilityModule } from '@archinest/observability';

@Module({})
export class TelemetryModule {
  static register(override?: DynamicModule): DynamicModule {
    return { module: TelemetryModule, imports: [override ?? ObservabilityModule.forRoot({ registerCls: false })] };
  }
}
