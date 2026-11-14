import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { DTO_VALIDATION_DEFAULTS, DomainExceptionFilter } from '@archinest/core';
import { AppConfigModule } from '@/configs/config.module.js';
import { OrderModule } from '@/configs/containers/order.module.js';
import { UserModule } from '@/configs/containers/user.module.js';
import { DatabaseModule } from '@/configs/database.module.js';
import { ResponseTimeInterceptor } from '@/helpers/interceptors/response-time.interceptor.js';

@Module({
  imports: [AppConfigModule, DatabaseModule, UserModule, OrderModule],
  providers: [
    { provide: APP_PIPE, useFactory: () => new ValidationPipe(DTO_VALIDATION_DEFAULTS) },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseTimeInterceptor },
  ],
})
export class AppModule {}
