import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '@/app.module.js';
import { AppConfig } from '@/configs/app.config.js';
import { configureApp } from '@/configs/app.setup.js';

async function bootstrap(): Promise<void> {
  const app = configureApp(await NestFactory.create(AppModule.register()));
  const { HTTP } = app.get(AppConfig);
  await app.listen(HTTP.SERVE_PORT, HTTP.SERVE_HOST);
}

void bootstrap();
