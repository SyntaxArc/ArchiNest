import 'reflect-metadata';
import { Controller, Get, Inject, Module, Param } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DomainExceptionFilter, InternalError, LogLevel, LoggingConfigSection, NotFoundError } from '@archinest/core';
import { ObservabilityModule, RequestContext, StructuredLogger } from '@archinest/observability';
import type { ObservabilityModuleForRootOptions } from '@archinest/observability';
import { createCapture, startMemory } from './otel_memory.js';
import type { Capture } from './otel_memory.js';
import { listen } from './otel_nest_app.js';
import type { ScenarioContext } from './scenario_context.js';

@Controller('orders')
class OrdersController {
  constructor(
    @Inject(RequestContext) private readonly requests: RequestContext,
    @Inject(StructuredLogger) private readonly logger: StructuredLogger,
  ) {}

  @Get(':id')
  show(@Param('id') id: string): { id: string; requestId: string | undefined } {
    this.requests.setActor({ id: 'user-9', type: 'user' });
    this.logger.log({ message: 'showing order', id, password: 'hunter2' });
    if (id === '404') throw new NotFoundError({ id });
    if (id === '500') throw new InternalError({ id });
    return { id, requestId: this.requests.requestId };
  }
}

@Controller('health')
class HealthLikeController {
  @Get()
  ok(): string {
    return 'ok';
  }
}

@Module({
  controllers: [OrdersController, HealthLikeController],
  providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
})
class OrdersModule {}

export type OrdersAppOptions = Partial<Pick<ObservabilityModuleForRootOptions, 'tracingInterceptor' | 'httpMetricsInterceptor' | 'httpMetricsPrefix' | 'requestIdHeader'>>;

export async function startOrdersApp(world: ScenarioContext, options: OrdersAppOptions = {}): Promise<INestApplication> {
  const telemetry = startMemory(world, { EXCLUDED_URLS: ['^/health'] });
  const capture: Capture = createCapture();
  world.store('log-capture', capture);
  const logging = new LoggingConfigSection();
  logging.LEVEL = LogLevel.Debug;
  const moduleRef = await Test.createTestingModule({
    imports: [
      ObservabilityModule.forRoot({ config: telemetry.config, logging, logDestination: capture.stream, startSdk: false, ...options }),
      OrdersModule,
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useLogger(app.get(StructuredLogger));
  await listen(world, app);
  return app;
}
