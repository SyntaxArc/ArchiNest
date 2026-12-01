import { Module, ValidationPipe } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { DTO_VALIDATION_DEFAULTS, DomainExceptionFilter } from '@archinest/core';
import { CachingModule } from '@/configs/containers/caching.module.js';
import { AppConfigModule } from '@/configs/containers/config.module.js';
import { AuthModule } from '@/configs/containers/auth.module.js';
import { OrderModule } from '@/configs/containers/order.module.js';
import { UserModule } from '@/configs/containers/user.module.js';
import { ProbesModule } from '@/configs/containers/probes.module.js';
import { TelemetryModule } from '@/configs/containers/telemetry.module.js';
import { DatabaseModule } from '@/configs/containers/database.module.js';
import { IdentityModule } from '@/configs/containers/identity.module.js';
import { selectPersistenceDriver } from '@/configs/persistence.section.js';
import type { PersistenceDriver } from '@/configs/persistence.section.js';
import { ResponseTimeInterceptor } from '@/helpers/interceptors/response-time.interceptor.js';

export interface AppModuleOptions {
  driver?: PersistenceDriver;
  identity?: DynamicModule;
  cache?: DynamicModule;
  telemetry?: DynamicModule;
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions = {}): DynamicModule {
    const driver = options.driver ?? selectPersistenceDriver();
    return {
      module: AppModule,
      imports: [
        AppConfigModule,
        DatabaseModule.register(driver),
        CachingModule.register(options.cache),
        TelemetryModule.register(options.telemetry),
        IdentityModule.register(options.identity),
        ProbesModule.register(driver),
        AuthModule,
        UserModule.register(driver),
        OrderModule.register(driver),
      ],
      providers: [
        { provide: APP_PIPE, useFactory: () => new ValidationPipe(DTO_VALIDATION_DEFAULTS) },
        { provide: APP_FILTER, useClass: DomainExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: ResponseTimeInterceptor },
      ],
    };
  }
}
