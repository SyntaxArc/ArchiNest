import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { buildConfig } from '@archinest/core';
import { AppConfig } from '../app.config.js';

@Global()
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  providers: [{ provide: AppConfig, useFactory: () => buildConfig(AppConfig) }],
  exports: [AppConfig],
})
export class AppConfigModule {}
